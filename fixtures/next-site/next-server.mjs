import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { Client } from "pg";

export async function availablePort() {
  const socket = createServer();
  socket.listen(0, "127.0.0.1");
  await once(socket, "listening");
  const { port } = socket.address();
  await new Promise((resolve) => socket.close(resolve));
  return port;
}

export async function isolatedDatabase(t) {
  const database = new URL(process.env.CMS_TEST_DATABASE_URL);
  const schema = "cms_next_" + randomBytes(12).toString("hex");
  const client = new Client({ connectionString: database.href });
  await client.connect();
  await client.query("CREATE SCHEMA " + schema);
  t.after(async () => {
    try {
      await client.query("DROP SCHEMA " + schema + " CASCADE");
    } finally {
      await client.end();
    }
  });
  database.searchParams.set("options", "-c search_path=" + schema);
  return { database, schema, client };
}

export async function withSite(env, run) {
  const origin = env.SITE_URL;
  const { port } = new URL(origin);
  const next = createRequire(import.meta.url).resolve("next/dist/bin/next");
  execFileSync(process.execPath, [next, "build"], { env, stdio: "inherit", timeout: 300000 });
  const server = spawn(process.execPath, [next, "start", "-H", "127.0.0.1", "-p", port], {
    env,
    stdio: "inherit",
  });
  const stopped = once(server, "exit");
  try {
    const deadline = Date.now() + 30000;
    while (true) {
      try {
        await fetch(origin);
        break;
      } catch (error) {
        if (Date.now() > deadline || server.exitCode !== null) throw error;
        await delay(100);
      }
    }
    return await run();
  } finally {
    server.kill();
    await stopped;
  }
}
