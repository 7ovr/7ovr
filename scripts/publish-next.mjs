import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const npm = process.env.npm_execpath;
if (!npm || !process.env.npm_config_user_agent?.startsWith("npm/"))
  throw new Error("Run npm run publish:next from the CMS repository.");
const args = process.argv.slice(2);
if (args.length && (args.length !== 1 || args[0] !== "--dry-run"))
  throw new Error("Usage: npm run publish:next [-- --dry-run]");

const registry = "--registry=https://registry.npmjs.org";
const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const head = git("rev-parse", "HEAD");
if (git("branch", "--show-current") !== "develop" || git("status", "--porcelain"))
  throw new Error("Start from a clean develop checkout.");
if (git("ls-remote", "--exit-code", "origin", "refs/heads/develop").split(/\s/)[0] !== head)
  throw new Error("Update develop to match origin/develop before publishing.");

const cms = new URL("../packages/cms/", import.meta.url);
const {
  name,
  version: base,
  dependencies,
} = JSON.parse(readFileSync(new URL("package.json", cms), "utf8"));
if (name !== "@7ovr/cms") throw new Error("Expected the @7ovr/cms package.");
for (const directory of ["core", "ui"]) {
  const dependency = JSON.parse(readFileSync(new URL(`../${directory}/package.json`, cms), "utf8"));
  const packageName = "@7ovr/" + directory;
  if (dependency.name !== packageName || dependencies[packageName] !== dependency.version)
    throw new Error("Pin the CMS dependency to the workspace version of " + packageName);
  const published = execFileSync(
    process.execPath,
    [npm, "view", `${packageName}@${dependency.version}`, "version", registry],
    { encoding: "utf8" },
  ).trim();
  if (published !== dependency.version)
    throw new Error("Publish the matching version of " + packageName + " first.");
}

const latest = execFileSync(
  process.execPath,
  [npm, "view", "@7ovr/cms", "dist-tags.latest", registry],
  {
    encoding: "utf8",
  },
).trim();
if (!/^\d+\.\d+\.\d+$/.test(latest)) throw new Error("Expected a stable latest version.");
const [major, minor, patch] = latest.split(".");
const version = `${major}.${minor}.${Number(patch) + 1}-next.${Date.now()}.g${head.slice(0, 12)}`;
const temp = mkdtempSync(join(tmpdir(), "cms-next-"));
try {
  execFileSync(process.execPath, [npm, "pack", "--silent", "--pack-destination", temp], {
    cwd: cms,
    stdio: "inherit",
  });
  execFileSync("tar", ["-xzf", join(temp, `7ovr-cms-${base}.tgz`), "-C", temp]);
  const file = join(temp, "package", "package.json");
  const manifest = JSON.parse(readFileSync(file, "utf8"));
  manifest.version = version;
  writeFileSync(file, JSON.stringify(manifest, null, 2) + "\n");
  execFileSync(
    process.execPath,
    [npm, "publish", "--ignore-scripts", "--access=public", "--tag=next", registry, ...args],
    { cwd: join(temp, "package"), stdio: "inherit" },
  );
} finally {
  rmSync(temp, { recursive: true, force: true });
}
