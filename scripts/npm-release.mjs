import { execFileSync } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import semver from "semver";

const packages = ["core", "ui", "cms", "crm", "analytics"].map((slug) => "@7ovr/" + slug);
const registry = "https://registry.npmjs.org/";

export function targetVersion({ latest, next }) {
  if (!latest || semver.valid(latest) !== latest || semver.prerelease(latest))
    throw new Error("Expected a stable latest tag");
  if (next === undefined) return latest;
  if (!next || semver.valid(next) !== next) throw new Error("Invalid next tag");
  return semver.gt(next, latest) ? next : latest;
}

async function readTags(name) {
  const response = await fetch(registry + name.replace("/", "%2f"), {
    headers: { "cache-control": "no-cache" },
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(name + " registry request failed with " + response.status);
  const metadata = await response.json();
  const tags = metadata["dist-tags"];
  if (metadata.name !== name || !metadata.versions?.[tags?.latest]?.dist?.integrity)
    throw new Error("Missing published latest version for " + name);
  return tags;
}

function setNext(name, version) {
  const npm = process.env.npm_execpath;
  if (!npm || !process.env.npm_config_user_agent?.startsWith("npm/"))
    throw new Error("Run npm run sync:next with npm.");
  execFileSync(
    process.execPath,
    [npm, "dist-tag", "add", name + "@" + version, "next", "--registry=" + registry],
    { stdio: "inherit" },
  );
}

export async function syncNext({
  dryRun = false,
  read = readTags,
  update = setNext,
  wait = delay,
  log = console.log,
} = {}) {
  const errors = [];
  for (const name of packages) {
    try {
      const current = await read(name);
      const target = targetVersion(current);
      if (target === current.next) {
        log(name + " keeps next at " + target);
        continue;
      }
      if (dryRun) {
        log(name + " would set next to " + target);
        continue;
      }
      const fresh = await read(name);
      if (fresh.latest !== current.latest || fresh.next !== current.next)
        throw new Error("Tags changed before the update. Rerun to check the new versions.");
      await update(name, target);
      for (let attempt = 0; ; attempt++) {
        const after = await read(name);
        if (after.latest !== current.latest) throw new Error("latest changed during verification");
        if (after.next === target) break;
        if (after.next !== current.next || attempt === 6)
          throw new Error("Could not verify next at " + target);
        await wait(2 ** attempt * 1000);
      }
      log(name + " verified next at " + target);
    } catch (error) {
      errors.push(name + " / " + error.message);
    }
  }
  if (errors.length) throw new Error(errors.join("\n"));
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  if (args.length && (args.length !== 1 || args[0] !== "--dry-run"))
    throw new Error("Usage: npm run sync:next [-- --dry-run]");
  await syncNext({ dryRun: args.length > 0 });
}
