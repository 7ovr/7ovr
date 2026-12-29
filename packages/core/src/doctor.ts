import { existsSync, readFileSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { z } from "zod";
import { createOriginGuard, isLoopback } from "@/security";
import { analyticsLimits, analyticsSetting } from "@/limits";
import { connect } from "@/postgres";

export const products = ["cms", "crm", "analytics"] as const;
type Product = (typeof products)[number];
const manifest = z.object({
  name: z.string(),
  sevenOvrMigrations: z.unknown().optional(),
  peerDependencies: z.record(z.string(), z.string()).optional(),
  peerDependenciesMeta: z
    .record(z.string(), z.object({ optional: z.boolean().optional() }))
    .optional(),
  version: z.string().min(1),
  dependencies: z.record(z.string(), z.string()).optional(),
});
function installed(name: string, dir = process.cwd(), peer = false) {
  const key = peer ? name : "@7ovr/" + name;
  for (const base of createRequire(join(dir, "package.json")).resolve.paths(key) ?? []) {
    const file = join(base, key, "package.json");
    if (!existsSync(file)) continue;
    const data = manifest.parse(JSON.parse(readFileSync(file, "utf8")));
    if (data.name !== key) throw new Error();
    return { ...data, root: realpathSync(join(base, key)) };
  }
}
export function detect() {
  if (!existsSync("package.json"))
    return products.filter((product) =>
      existsSync(join("node_modules", "@7ovr", product, "package.json")),
    );
  const application = JSON.parse(readFileSync("package.json", "utf8"));
  return products.filter((product) =>
    ["dependencies", "devDependencies", "optionalDependencies"].some((section) =>
      Object.hasOwn(application[section] ?? {}, "@7ovr/" + product),
    ),
  );
}

const { satisfies } = createRequire(import.meta.url)("semver") as {
  satisfies: (version: string, range: string) => boolean;
};
export function includeOwner(requested: readonly Product[], available: readonly Product[]) {
  const owner = products.find(
    (product) => available.includes(product) || requested.includes(product),
  );
  return products.filter((product) => product === owner || requested.includes(product));
}
export function packages(selected: readonly Product[]) {
  const issues: string[] = [];
  const versions = new Map<string, string>();
  for (const name of selected) {
    const pkg = installed(name);
    if (!pkg) {
      issues.push("Install @7ovr/" + name + ".");
      continue;
    }
    for (const peer of ["next", "react", "react-dom"]) {
      const range = pkg.peerDependencies?.[peer];
      if (!range) continue;
      const actual = installed(peer, pkg.root, true)?.version;
      const app = installed(peer, process.cwd(), true)?.version;
      if (!actual && pkg.peerDependenciesMeta?.[peer]?.optional && !app) continue;
      if (!actual || !satisfies(actual, range) || (app && !satisfies(app, range)))
        issues.push(
          "@7ovr/" +
            name +
            " requires " +
            peer +
            " " +
            range +
            ", resolved " +
            (actual ?? "none") +
            ", application " +
            (app ?? "none") +
            ".",
        );
    }
    for (const dep of ["core", "ui"]) {
      const key = "@7ovr/" + dep;
      const expected = pkg.dependencies?.[key];
      const actual = installed(dep, pkg.root)?.version;
      const root = installed(dep)?.version;
      if (
        !actual ||
        actual !== expected ||
        (root && root !== actual) ||
        (versions.has(dep) && versions.get(dep) !== actual)
      )
        issues.push(
          "Check " +
            key +
            " compatibility with @7ovr/" +
            name +
            ". Expected " +
            (expected ?? "a version pin") +
            ", resolved " +
            (actual ?? "none") +
            ", application " +
            (root ?? "none") +
            ".",
        );
      if (actual) versions.set(dep, actual);
    }
  }
  return issues;
}

export function configuration(
  selected: readonly Product[],
  independent: boolean,
  env: NodeJS.ProcessEnv,
) {
  const issues: string[] = [];
  const db = URL.parse(env.DATABASE_URL ?? "");
  if (
    !db ||
    !["postgres:", "postgresql:"].includes(db.protocol) ||
    (!db.hostname && !db.searchParams.get("host"))
  )
    issues.push("Set DATABASE_URL to a PostgreSQL connection URL.");
  if ((env.BETTER_AUTH_SECRET?.length ?? 0) < 32)
    issues.push("Set BETTER_AUTH_SECRET to at least 32 characters.");
  for (const owner of independent ? selected : selected.slice(0, 1)) {
    const key = owner.toUpperCase() + "_ADMIN_PASSWORD_HASH";
    if (!/^[a-f0-9]{32}:[a-f0-9]{128}$/.test(env[key] ?? ""))
      issues.push("Check " + key + " using " + owner + "-credentials.");
  }
  const fallback =
    selected[0] === "cms" && (!independent || selected.length === 1)
      ? env.VERCEL_PROJECT_PRODUCTION_URL
        ? "https://" + env.VERCEL_PROJECT_PRODUCTION_URL
        : env.CMS_ORIGIN
      : undefined;
  try {
    createOriginGuard(env.SITE_URL ?? fallback ?? "");
  } catch {
    issues.push("Set SITE_URL to the canonical HTTPS origin or local HTTP origin.");
  }
  if (selected.includes("cms") && env.CMS_ORIGIN !== undefined) {
    try {
      createOriginGuard(env.CMS_ORIGIN);
    } catch {
      issues.push("Check the CMS_ORIGIN origin.");
    }
  }
  if (selected.includes("cms")) {
    const site = env.SITE_URL ?? fallback;
    const origin = env.CMS_ORIGIN ?? site;
    if (!independent && selected.length > 1 && site && origin !== site)
      issues.push("Use matching CMS_ORIGIN and SITE_URL for shared sign-in.");
    if (
      env.CMS_LOCAL_MEDIA_DIRECTORY &&
      !(env.CMS_PRIVATE_BLOB_TOKEN ?? env.BLOB_READ_WRITE_TOKEN) &&
      !isLoopback(URL.parse(origin ?? "")?.hostname ?? "")
    )
      issues.push(
        "CMS_LOCAL_MEDIA_DIRECTORY requires a loopback CMS origin. Configure CMS_PRIVATE_BLOB_TOKEN for a public origin.",
      );
  }
  if (selected.includes("analytics")) {
    for (const name of Object.keys(analyticsLimits) as (keyof typeof analyticsLimits)[]) {
      try {
        analyticsSetting(name, env);
      } catch (error) {
        if (!(error instanceof RangeError)) throw error;
        issues.push(error.message);
      }
    }
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: env.ANALYTICS_TIME_ZONE ?? "UTC" });
    } catch {
      issues.push("Set ANALYTICS_TIME_ZONE to an IANA time zone.");
    }
  }
  return issues;
}

const migrationList = z.record(
  z.string().regex(/^[a-z][a-z0-9_]{0,40}$/),
  z.array(z.string().regex(/^\d{3}-[a-z0-9-]+\.sql$/)).min(1),
);
export function migrationPlan(selected: readonly Product[]) {
  const ledgers: Record<string, string[]> = {};
  const issues: string[] = [];
  for (const product of selected) {
    const data = migrationList.safeParse(installed(product)?.sevenOvrMigrations).data;
    if (
      !data ||
      !data[product] ||
      Object.keys(data).some((key) => key !== product && !key.startsWith(product + "_"))
    ) {
      issues.push(
        "Missing migration manifest for @7ovr/" + product + ". Check the installed version.",
      );
      continue;
    }
    Object.assign(ledgers, data);
  }
  return { issues, ledgers };
}

const route = z.object({ entryId: z.string().min(1), locale: z.string().min(1), path: z.string() });
type Route = z.infer<typeof route> & {
  kind: "pages" | "posts";
  model: string;
  previous: string | null;
};

export async function inspectDatabase(
  url: string,
  selected: readonly Product[],
  independent: boolean,
  checkRoutes: boolean,
  plan = migrationPlan(selected),
) {
  const { ledgers } = plan;
  const pool = connect(url);
  const issues = [...plan.issues];
  let routes: Route[] = [];
  try {
    const client = await pool.connect();
    try {
      await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
      await client.query("SET LOCAL statement_timeout='5s'");
      let cmsReady = !!ledgers.cms;
      for (const [namespace, expected] of Object.entries(ledgers)) {
        const owner = selected.find((p) => namespace === p || namespace.startsWith(p + "_"));
        if (!owner || (namespace.endsWith("_auth") && !independent && owner !== selected[0]))
          continue;
        const table = namespace + "_migrations";
        const exists = await client.query("SELECT to_regclass($1) IS NOT NULL AS present", [table]);
        const rows = exists.rows[0].present
          ? (
              await client.query<{ name: string }>(
                "SELECT name FROM " + table + " ORDER BY name LIMIT 100",
              )
            ).rows
          : [];
        if (
          rows.length !== expected.length ||
          expected.some((name, i) => {
            const [file, digest, extra] = rows[i]?.name.split(":") ?? [];
            return file !== name || !/^[a-f0-9]{64}$/.test(digest ?? "") || extra !== undefined;
          })
        ) {
          if (owner === "cms") cmsReady = false;
          issues.push(
            (!exists.rows[0].present
              ? "Missing table "
              : rows.some((row) => row.name.endsWith(":pending"))
                ? "Pending migration in "
                : rows.length < expected.length
                  ? "Missing migration in "
                  : "Unexpected migration in ") +
              table +
              " with " +
              owner +
              "-migrate" +
              (!independent && owner !== selected[0] ? " --shared-auth" : "") +
              ".",
          );
        }
      }
      if (checkRoutes && cmsReady) {
        routes = (
          await client.query<Route>(`SELECT h.entry_id AS "entryId", h.scope AS locale, h.path, e.kind, e.model, d.public_path AS previous FROM cms_drafts d
     JOIN cms_history h ON (h.entry_id,h.scope,h.revision)=(d.entry_id,d.scope,d.live_revision)
     JOIN cms_entries e ON e.id=d.entry_id
     WHERE d.scope<>'' AND NOT e.host_page AND e.kind IN ('pages','posts')`)
        ).rows;
      }
    } finally {
      try {
        await client.query("ROLLBACK");
      } finally {
        client.release(true);
      }
    }
  } finally {
    await pool.end();
  }
  return { issues, routes };
}

export async function inspectSite(input: unknown, live: Route[]) {
  const pkg = installed("cms");
  if (!pkg) throw new Error();
  const cms = await import(pathToFileURL(join(pkg.root, "dist/index.js")).href);
  const { routes = [], ...config } = z
    .object({ routes: z.array(route).optional() })
    .passthrough()
    .parse(input);
  const site = cms.defineConfig(config);
  let published = live;
  if (live.length) {
    const routing = await import(pathToFileURL(join(pkg.root, "dist/routing.js")).href);
    if (!routing.reconciledRoutes) throw new Error("Update the CMS to check stored routes.");
    published = routing.reconciledRoutes(site, live);
  }
  const all = [...published, ...routes];
  if (all.some((r) => !site.locales.includes(r.locale))) throw new Error("Unknown route locale");
  cms.createRouteIndex(site, all);
}

export function nextGuidance(selected: readonly Product[]) {
  const tips = [];
  if (selected.includes("cms"))
    tips.push(
      'With Next.js 16.5 Cache Components, use cms.optionalCatchAllParams for [[...cmsPath]] and add "use cache" to the public reader shared by the page and metadata. For new paths, set "export const instant = false" on the catch-all page. Keep previews uncached.',
    );
  if (selected.includes("crm"))
    tips.push(
      "For HTML forms, redirect to a separate /contact/sent page to avoid reading searchParams during prerendering.",
    );
  return tips;
}

export function example(selected: readonly Product[], independent: boolean) {
  const owner = selected[0]!;
  const commands = ["npm install @7ovr/core " + selected.map((p) => "@7ovr/" + p).join(" ")];
  const imports = ['import { connect } from "@7ovr/core/postgres";'];
  const wiring = ["const pool = connect(process.env.DATABASE_URL!);"];
  for (const p of selected) {
    const shared = !independent && p !== owner;
    if (!shared) commands.push("npx " + p + "-credentials");
    commands.push("npx " + p + "-migrate" + (shared ? " --shared-auth" : ""));
    if (p === "cms") {
      imports.push('import { createCms } from "@7ovr/cms/next";', 'import { site } from "./site";');
      wiring.push("export const cms = createCms(site, { pool });");
    } else if (p === "crm") {
      imports.push('import { createCrm } from "@7ovr/crm";', 'import { forms } from "./forms";');
      wiring.push(
        "export const crm = createCrm(forms, { pool" +
          (shared ? ", authorizeAdmin: cms.authorizeAdmin" : "") +
          " });",
      );
    } else {
      imports.push('import { createAnalytics } from "@7ovr/analytics";');
      wiring.push(
        "export const analytics = createAnalytics({ pool" +
          (shared
            ? ", authorizeAdmin: " + owner + '.authorizeAdmin, authNamespace: "' + owner + '"'
            : "") +
          " });",
      );
    }
  }
  return [
    "Set SITE_URL and DATABASE_URL first. Store each password hash and one BETTER_AUTH_SECRET in .env.local.",
    ...commands,
    ...nextGuidance(selected),
    "",
    "Server module (TypeScript)",
    ...imports,
    ...wiring,
  ].join("\n");
}
