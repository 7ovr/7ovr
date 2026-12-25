import { execFileSync } from "node:child_process";
import { mkdirSync, cpSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { resolve, join, dirname } from "node:path";
const destination = process.argv[2];
if (!destination || process.argv.length !== 3)
  throw new Error("Usage: pnpm example <new-directory>");
const out = resolve(destination);
const source = resolve("fixtures/next-site");
mkdirSync(out);
try {
  const archives = join(out, "packages");
  mkdirSync(archives);
  for (const file of [
    "app",
    "site.mjs",
    "document.jsx",
    "editor.js",
    "html.jsx",
    "next.config.mjs",
    "proxy.js",
    "README.md",
    "seed.mjs",
  ])
    cpSync(join(source, file), join(out, file), {
      recursive: true,
      filter: (file) => !file.split(/[\\/]/).at(-1).startsWith("."),
    });
  const { dependencies } = JSON.parse(readFileSync(join(source, "package.json"), "utf8"));
  for (const name of ["core", "ui", "cms", "crm", "analytics"]) {
    const cwd = resolve("packages", name);
    execFileSync(process.execPath, ["../../scripts/build-docs.mjs"], { cwd });
    const [pkg] = JSON.parse(
      execFileSync(
        process.platform === "win32" ? process.execPath : "npm",
        [
          ...(process.platform === "win32"
            ? [join(dirname(process.execPath), "node_modules/npm/bin/npm-cli.js")]
            : []),
          "pack",
          "--json",
          "--ignore-scripts",
          "--pack-destination",
          archives,
        ],
        { cwd, encoding: "utf8" },
      ),
    );
    dependencies["@7ovr/" + name] = "file:packages/" + pkg.filename;
  }
  writeFileSync(
    join(out, "package.json"),
    JSON.stringify(
      {
        name: "7ovr-example",
        private: true,
        type: "module",
        scripts: {
          dev: "next dev",
          build: "next build",
          start: "next start",
          seed: "node --env-file=.env.local seed.mjs",
        },
        dependencies,
      },
      null,
      2,
    ) + "\n",
  );
  writeFileSync(join(out, ".gitignore"), "node_modules/\n.next/\n.env*\n.cms-media/\n");
} catch (error) {
  rmSync(out, { recursive: true, force: true });
  throw error;
}
console.log("Example ready. Follow the README in", out);
