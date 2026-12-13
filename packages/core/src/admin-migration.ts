import { validateNamespace } from "@/namespace";
import type { Migration } from "@/postgres";

export function adminMigration(namespace: string): Migration {
  validateNamespace(namespace);
  return {
    name: "001-admin.sql",
    sql: `CREATE TABLE ${namespace}_editor (
  id text PRIMARY KEY, name text NOT NULL, email text NOT NULL UNIQUE,
  "emailVerified" boolean NOT NULL, image text,
  "createdAt" timestamptz NOT NULL DEFAULT now(), "updatedAt" timestamptz NOT NULL DEFAULT now()
);
INSERT INTO ${namespace}_editor (id, name, email, "emailVerified")
VALUES ('site-editor', 'Editor', 'editor@${namespace}.invalid', false);

CREATE TABLE ${namespace}_session (
  id text PRIMARY KEY, token text NOT NULL UNIQUE,
  "userId" text NOT NULL REFERENCES ${namespace}_editor(id),
  "expiresAt" timestamptz NOT NULL, "ipAddress" text, "userAgent" text,
  "createdAt" timestamptz NOT NULL, "updatedAt" timestamptz NOT NULL
);
CREATE INDEX ${namespace}_session_editor ON ${namespace}_session("userId");
CREATE TABLE ${namespace}_auth_account (
  id text PRIMARY KEY, "accountId" text NOT NULL, "providerId" text NOT NULL,
  "userId" text NOT NULL REFERENCES ${namespace}_editor(id), "accessToken" text,
  "refreshToken" text, "idToken" text, "accessTokenExpiresAt" timestamptz,
  "refreshTokenExpiresAt" timestamptz, scope text, password text,
  "createdAt" timestamptz NOT NULL, "updatedAt" timestamptz NOT NULL,
  UNIQUE ("providerId", "accountId")
);
CREATE TABLE ${namespace}_auth_verification (
  id text PRIMARY KEY, identifier text NOT NULL, value text NOT NULL,
  "expiresAt" timestamptz NOT NULL, "createdAt" timestamptz NOT NULL, "updatedAt" timestamptz NOT NULL
);
CREATE TABLE ${namespace}_login_limits (
  key text PRIMARY KEY, attempts integer NOT NULL, expires_at timestamptz NOT NULL
);
`,
  };
}
