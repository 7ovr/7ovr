import { createHmac } from "node:crypto";
import { betterAuth } from "better-auth";
import { APIError, createAuthEndpoint } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import { hashPassword, verifyPassword } from "better-auth/crypto";
import { z } from "zod";
import type { Pool } from "pg";
import { transaction } from "@/postgres";
import { validateNamespace } from "@/namespace";
import {
  AccessError,
  BodyTooLargeError,
  createOriginGuard,
  normalizeClientAddress,
  readBody,
} from "@/security";
export { adminMigration } from "@/admin-migration";

export interface AdminCredentials {
  origin: string;
  passwordHash: string;
  secret: string;
}

export async function hashAdminPassword(password: string): Promise<string> {
  if (typeof password !== "string" || !password || password.length > 1024)
    throw new Error("Expected a password between 1 and 1024 characters");
  return hashPassword(password);
}

function denied(status: number) {
  return new Response(null, { status, headers: { "cache-control": "no-store" } });
}

async function limitPasswordAttempts(
  pool: Pool,
  namespace: string,
  secret: string,
  headers: Headers | undefined,
) {
  const table = namespace + "_login_limits";
  const buckets: [string, number][] = [["site", 60]];
  const address =
    process.env.VERCEL === "1"
      ? normalizeClientAddress(headers?.get("x-vercel-forwarded-for")?.split(",", 1)[0]?.trim())
      : undefined;
  if (address) buckets.push([createHmac("sha256", secret).update(address).digest("hex"), 10]);
  await transaction(pool, async (client) => {
    await client.query("DELETE FROM " + table + " WHERE expires_at <= now()");
    for (const [key, limit] of buckets) {
      const attempt = await client.query(
        `INSERT INTO ${table}(key,attempts,expires_at) VALUES ($1,1,now()+interval '1 minute')
        ON CONFLICT(key) DO UPDATE SET attempts=${table}.attempts+1
        WHERE ${table}.attempts<$2 RETURNING attempts`,
        [key, limit],
      );
      if (!attempt.rowCount) throw new APIError("TOO_MANY_REQUESTS");
    }
  });
}

export function createAdminAuth(pool: Pool, options: AdminCredentials & { namespace: string }) {
  const { namespace, origin, passwordHash, secret } = options;
  validateNamespace(namespace);
  if (!pool || typeof pool.connect !== "function" || typeof pool.query !== "function")
    throw new Error("Expected a PostgreSQL pool");
  const basePath = "/api/" + namespace + "/auth";
  const checkOrigin = createOriginGuard(origin);
  if (
    typeof passwordHash !== "string" ||
    !/^[a-f0-9]{32}:[a-f0-9]{128}$/.test(passwordHash) ||
    typeof secret !== "string" ||
    secret.length < 32
  )
    throw new Error(
      "Configure a Better Auth scrypt password hash and a secret of at least 32 characters",
    );
  const sessionSecret = createHmac("sha256", secret)
    .update(namespace + "-session:" + passwordHash)
    .digest("hex");
  const auth = betterAuth({
    baseURL: origin,
    basePath,
    secret: sessionSecret,
    database: pool,
    trustedOrigins: [origin],
    user: { modelName: namespace + "_editor" },
    account: { modelName: namespace + "_auth_account" },
    verification: { modelName: namespace + "_auth_verification" },
    session: {
      modelName: namespace + "_session",
      expiresIn: 60 * 60 * 24,
      disableSessionRefresh: true,
      cookieCache: { enabled: false },
    },
    advanced: {
      cookiePrefix: namespace + "-editor",
      useSecureCookies: origin.startsWith("https:"),
    },
    rateLimit: { enabled: false },
    plugins: [
      {
        id: namespace + "-editor",
        endpoints: {
          sharedPassword: createAuthEndpoint(
            "/password",
            { method: "POST", body: z.object({ password: z.string().min(1).max(1024) }) },
            async (ctx) => {
              await limitPasswordAttempts(pool, namespace, secret, ctx.headers);
              if (!(await verifyPassword({ hash: passwordHash, password: ctx.body.password })))
                throw new APIError("UNAUTHORIZED");
              const user = await ctx.context.internalAdapter.findUserById("site-editor");
              if (!user) throw new Error("Missing admin migration");
              const session = await ctx.context.internalAdapter.createSession(user.id);
              await setSessionCookie(ctx, { session, user });
              return ctx.json({ signedIn: true });
            },
          ),
        },
      },
    ],
  });
  return {
    async handler(request: Request): Promise<Response> {
      try {
        checkOrigin(request);
      } catch (error) {
        if (error instanceof AccessError) return denied(error.status);
        throw error;
      }
      const path = new URL(request.url).pathname;
      const allowed =
        (request.method === "POST" &&
          [basePath + "/password", basePath + "/sign-out"].includes(path)) ||
        (request.method === "GET" && path === basePath + "/get-session");
      if (!allowed) return denied(404);
      if (request.body) {
        try {
          const bytes = await readBody(request, 16 * 1024);
          request = new Request(request.url, {
            method: request.method,
            headers: request.headers,
            body: new Uint8Array(bytes),
            signal: request.signal,
          });
        } catch (error) {
          if (error instanceof BodyTooLargeError) return denied(413);
          throw error;
        }
      }
      const response = await auth.handler(request);
      response.headers.set("Cache-Control", "no-store");
      return response;
    },
    async authorize(request: Request, method: "GET" | "POST") {
      checkOrigin(request);
      if ((method !== "GET" && method !== "POST") || request.method !== method)
        throw new AccessError(405);
      const session = await auth.api.getSession({ headers: request.headers });
      if (session?.user.id !== "site-editor") throw new AccessError(401);
    },
  };
}
