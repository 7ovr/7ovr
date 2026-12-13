import { createHmac } from "node:crypto";
import { betterAuth } from "better-auth";
import { APIError, createAuthEndpoint } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import { verifyPassword } from "better-auth/crypto";
import { z } from "zod";
import type { Pool } from "pg";
import { transaction } from "@/postgres/connection";

import { EditorAccessError, type EditorOptions } from "@/editor/options";

const basePath = "/api/cms/auth";

async function limitPasswordAttempts(pool: Pool, secret: string, headers: Headers | undefined) {
  const buckets: [string, number][] = [["site", 60]];
  const address =
    process.env.VERCEL === "1"
      ? headers?.get("x-vercel-forwarded-for")?.split(",")[0]?.trim()
      : undefined;
  if (address) buckets.push([createHmac("sha256", secret).update(address).digest("hex"), 10]);
  await transaction(pool, async (client) => {
    await client.query("DELETE FROM cms_login_limits WHERE expires_at <= now()");
    for (const [key, limit] of buckets) {
      const attempt = await client.query(
        `INSERT INTO cms_login_limits(key,attempts,expires_at) VALUES ($1,1,now()+interval '1 minute')
        ON CONFLICT(key) DO UPDATE SET attempts=cms_login_limits.attempts+1
        WHERE cms_login_limits.attempts<$2 RETURNING attempts`,
        [key, limit],
      );
      if (!attempt.rowCount) throw new APIError("TOO_MANY_REQUESTS");
    }
  });
}

export function createEditorAuth(options: EditorOptions, pool: Pool) {
  const { origin, passwordHash, secret } = options;
  const site = new URL(origin);
  if (
    site.origin !== origin ||
    (site.protocol !== "https:" &&
      !(site.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(site.hostname)))
  )
    throw new Error("Configure the canonical HTTPS site origin or local HTTP origin");
  if (!/^[a-f0-9]{32}:[a-f0-9]{128}$/.test(passwordHash) || !secret || secret.length < 32)
    throw new Error(
      "Configure a Better Auth scrypt password hash and a secret of at least 32 characters",
    );
  const sessionSecret = createHmac("sha256", secret)
    .update("cms-session:" + passwordHash)
    .digest("hex");
  const auth = betterAuth({
    baseURL: origin,
    basePath,
    secret: sessionSecret,
    database: pool,
    trustedOrigins: [origin],
    user: { modelName: "cms_editor" },
    account: { modelName: "cms_auth_account" },
    verification: { modelName: "cms_auth_verification" },
    session: {
      modelName: "cms_session",
      expiresIn: 60 * 60 * 24,
      disableSessionRefresh: true,
      cookieCache: { enabled: false },
    },
    advanced: { cookiePrefix: "cms-editor", useSecureCookies: site.protocol === "https:" },
    rateLimit: { enabled: false },
    plugins: [
      {
        id: "cms-editor",
        endpoints: {
          sharedPassword: createAuthEndpoint(
            "/password",
            { method: "POST", body: z.object({ password: z.string().min(1).max(1024) }) },
            async (ctx) => {
              await limitPasswordAttempts(pool, secret, ctx.headers);
              if (!(await verifyPassword({ hash: passwordHash, password: ctx.body.password })))
                throw new APIError("UNAUTHORIZED");
              const user = await ctx.context.internalAdapter.findUserById("site-editor");
              if (!user) throw new Error("Missing CMS editor migration");
              const session = await ctx.context.internalAdapter.createSession(user.id);
              await setSessionCookie(ctx, { session, user });
              return ctx.json({ signedIn: true });
            },
          ),
        },
      },
    ],
  });
  function checkOrigin(request: Request) {
    const host = request.headers.get("host");
    if (
      new URL(request.url).origin !== origin ||
      (host !== null && host.toLowerCase() !== site.host) ||
      (request.method !== "GET" && request.headers.get("origin") !== origin)
    )
      throw new EditorAccessError(403);
  }
  return {
    async handler(request: Request): Promise<Response> {
      try {
        checkOrigin(request);
      } catch {
        return new Response(null, { status: 403 });
      }
      const path = new URL(request.url).pathname;
      const allowed =
        (request.method === "POST" &&
          [basePath + "/password", basePath + "/sign-out"].includes(path)) ||
        (request.method === "GET" && path === basePath + "/get-session");
      if (!allowed) return new Response(null, { status: 404 });
      const response = await auth.handler(request);
      response.headers.set("Cache-Control", "no-store");
      return response;
    },
    async authorize(request: Request, method: "GET" | "POST") {
      checkOrigin(request);
      if (request.method !== method) throw new EditorAccessError(405);
      const session = await auth.api.getSession({ headers: request.headers });
      if (session?.user.id !== "site-editor") throw new EditorAccessError(401);
    },
  };
}
