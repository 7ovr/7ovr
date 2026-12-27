import { maxPasswordLength } from "@/limits";
import { randomBytes, createHmac } from "node:crypto";
import { betterAuth } from "better-auth";
import { APIError, createAuthEndpoint } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import { hashPassword, verifyPassword } from "better-auth/crypto";
import { z } from "zod";
import type { Pool } from "pg";
import { consumeAttempts, openDatabase } from "@/postgres";
import { validateNamespace } from "@/namespace";
import {
  AccessError,
  BodyTooLargeError,
  BodyTimeoutError,
  createOriginGuard,
  rateLimitAddress,
  type ClientAddress,
  type TrafficPolicy,
  createRequestGate,
  readBody,
} from "@/security";
export { adminMigration } from "@/admin-migration";

export type AuthorizeAdmin = ReturnType<typeof createAdminAuth>["authorize"];

export interface AdminCredentials {
  clientAddress?: ClientAddress;
  traffic?: TrafficPolicy;
  origin: string;
  passwordHash: string;
  secret: string;
}

export async function hashAdminPassword(password: string): Promise<string> {
  if (typeof password !== "string" || !password || password.length > maxPasswordLength)
    throw new Error("Expected a password between 1 and 1024 characters");
  return hashPassword(password);
}

export async function generateAdminCredentials(password = randomBytes(24).toString("base64url")) {
  return {
    password,
    passwordHash: await hashAdminPassword(password),
    secret: randomBytes(32).toString("hex"),
  };
}

function denied(status: number) {
  return new Response(null, {
    status,
    headers: { "cache-control": "no-store", ...(status === 429 ? { "retry-after": "60" } : {}) },
  });
}

async function limitPasswordAttempts(
  pool: Pool,
  namespace: string,
  secret: string,
  address: string | undefined,
  siteLimit: number,
  clientLimit: number,
) {
  return consumeAttempts(
    pool,
    namespace,
    "login",
    siteLimit,
    address
      ? { key: createHmac("sha256", secret).update(address).digest("hex"), limit: clientLimit }
      : undefined,
  );
}

export function createAdminAuth(
  pool: Pool,
  options: AdminCredentials & { namespace: string; draftRecovery?: boolean },
) {
  const { namespace, origin, passwordHash, secret } = options;
  validateNamespace(namespace);
  openDatabase(pool);
  const siteLimit = options.traffic?.loginsPerMinute ?? 60;
  const clientLimit = options.traffic?.clientLoginsPerMinute ?? 10;
  if ([siteLimit, clientLimit].some((n) => !Number.isSafeInteger(n) || n < 1 || n > 2147483647))
    throw new RangeError("Invalid login limit");
  const login = createRequestGate("login", options.traffic);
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
            {
              method: "POST",
              body: z.object({ password: z.string().min(1).max(maxPasswordLength) }),
            },
            async (ctx) => {
              if (!(await verifyPassword({ hash: passwordHash, password: ctx.body.password })))
                throw new APIError("UNAUTHORIZED");
              const user = await ctx.context.internalAdapter.findUserById("site-editor");
              if (!user) throw new Error("Missing admin migration");
              // Rate limiting uses a keyed digest. Keep raw request metadata out of editor sessions.
              const session = await ctx.context.internalAdapter.createSession(user.id, false, {
                ipAddress: null,
                userAgent: null,
              });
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
      if (
        namespace === "cms" &&
        options.draftRecovery === true &&
        request.method === "POST" &&
        path === basePath + "/recovery-key"
      ) {
        const session = await auth.api.getSession({ headers: request.headers });
        if (session?.user.id !== "site-editor") return denied(401);
        const key = createHmac("sha256", sessionSecret)
          .update(JSON.stringify(["cms-recovery-v1", origin, session.session.id]))
          .digest("base64");
        return Response.json(
          { key, expiresAt: session.session.expiresAt.getTime() },
          {
            headers: { "cache-control": "private, no-store" },
          },
        );
      }
      const allowed =
        (request.method === "POST" &&
          [basePath + "/password", basePath + "/sign-out"].includes(path)) ||
        (request.method === "GET" && path === basePath + "/get-session");
      if (!allowed) return denied(404);
      const signingIn = path === basePath + "/password";
      const handle = async () => {
        let address: string | undefined;
        if (signingIn) {
          try {
            address = rateLimitAddress(request, options.clientAddress);
          } catch {
            return denied(503);
          }
        }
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
            if (error instanceof BodyTimeoutError) return denied(408);
            if (error instanceof BodyTooLargeError) return denied(413);
            throw error;
          }
        }
        if (signingIn) {
          try {
            if (
              !(await limitPasswordAttempts(
                pool,
                namespace,
                secret,
                address,
                siteLimit,
                clientLimit,
              ))
            )
              return denied(429);
          } catch {
            return denied(503);
          }
        }
        const response = await auth.handler(request);
        response.headers.set("Cache-Control", "no-store");
        return response;
      };
      return signingIn ? login(request, handle) : handle();
    },
    async authorize(request: Request, method: "GET" | "POST"): Promise<void> {
      checkOrigin(request);
      if ((method !== "GET" && method !== "POST") || request.method !== method)
        throw new AccessError(405);
      const session = await auth.api.getSession({ headers: request.headers });
      if (session?.user.id !== "site-editor") throw new AccessError(401);
    },
  };
}
