CREATE TABLE cms_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('pages', 'posts')),
  model text NOT NULL,
  host_page boolean NOT NULL DEFAULT false CHECK (NOT host_page OR kind = 'pages')
);

CREATE UNIQUE INDEX cms_entries_host_page ON cms_entries(model) WHERE host_page;

CREATE TABLE cms_history (
  entry_id uuid NOT NULL REFERENCES cms_entries(id),
  scope text NOT NULL,
  revision integer NOT NULL,
  content jsonb NOT NULL,
  path text,
  published_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (entry_id, scope, revision)
);

CREATE TABLE cms_drafts (
  entry_id uuid NOT NULL REFERENCES cms_entries(id),
  scope text NOT NULL,
  revision integer NOT NULL,
  content jsonb NOT NULL,
  path text,
  live_revision integer,
  public_path text UNIQUE,
  PRIMARY KEY (entry_id, scope),
  FOREIGN KEY (entry_id, scope, live_revision)
    REFERENCES cms_history(entry_id, scope, revision)
);

CREATE TABLE cms_editor (
  id text PRIMARY KEY, name text NOT NULL, email text NOT NULL UNIQUE,
  "emailVerified" boolean NOT NULL, image text,
  "createdAt" timestamptz NOT NULL DEFAULT now(), "updatedAt" timestamptz NOT NULL DEFAULT now()
);
INSERT INTO cms_editor (id, name, email, "emailVerified")
VALUES ('site-editor', 'Editor', 'editor@cms.invalid', false);

CREATE TABLE cms_session (
  id text PRIMARY KEY, token text NOT NULL UNIQUE,
  "userId" text NOT NULL REFERENCES cms_editor(id),
  "expiresAt" timestamptz NOT NULL, "ipAddress" text, "userAgent" text,
  "createdAt" timestamptz NOT NULL, "updatedAt" timestamptz NOT NULL
);
CREATE INDEX cms_session_editor ON cms_session("userId");
CREATE TABLE cms_auth_account (
  id text PRIMARY KEY, "accountId" text NOT NULL, "providerId" text NOT NULL,
  "userId" text NOT NULL REFERENCES cms_editor(id), "accessToken" text,
  "refreshToken" text, "idToken" text, "accessTokenExpiresAt" timestamptz,
  "refreshTokenExpiresAt" timestamptz, scope text, password text,
  "createdAt" timestamptz NOT NULL, "updatedAt" timestamptz NOT NULL,
  UNIQUE ("providerId", "accountId")
);
CREATE TABLE cms_auth_verification (
  id text PRIMARY KEY, identifier text NOT NULL, value text NOT NULL,
  "expiresAt" timestamptz NOT NULL, "createdAt" timestamptz NOT NULL, "updatedAt" timestamptz NOT NULL
);
CREATE TABLE cms_login_limits (
  key text PRIMARY KEY, attempts integer NOT NULL, expires_at timestamptz NOT NULL
);
CREATE TABLE cms_media (
  id uuid PRIMARY KEY, pathname text NOT NULL UNIQUE, url text,
  width integer NOT NULL, height integer NOT NULL, bytes integer NOT NULL
);

CREATE TABLE cms_route_redirects (
  source_path text PRIMARY KEY,
  entry_id uuid NOT NULL,
  scope text NOT NULL,
  FOREIGN KEY (entry_id, scope) REFERENCES cms_drafts(entry_id, scope)
);
CREATE INDEX cms_route_redirects_translation ON cms_route_redirects(entry_id, scope);

CREATE FUNCTION cms_path_key(path text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
  SELECT normalize(lower(convert_from(decode(string_agg(
    CASE WHEN left(piece[1], 1) = '%' THEN substring(piece[1] from 2)
         ELSE encode(convert_to(piece[1], 'UTF8'), 'hex') END, '' ORDER BY ord
  ), 'hex'), 'UTF8')), NFC)
  FROM regexp_matches(path, '%[0-9a-fA-F]{2}|.', 'g') WITH ORDINALITY AS parts(piece, ord)
$$;
CREATE UNIQUE INDEX cms_drafts_folded_path ON cms_drafts(cms_path_key(public_path)) WHERE public_path IS NOT NULL;
CREATE INDEX cms_route_redirects_source_key ON cms_route_redirects(cms_path_key(source_path));
