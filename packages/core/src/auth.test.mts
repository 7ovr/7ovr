import { createAdminAuth, adminMigration, type AdminCredentials } from "@7ovr/core/auth";
import { connect, transaction, runMigrations } from "@7ovr/core/postgres";
import { readBody } from "@7ovr/core/security";

export async function example(url: string, credentials: AdminCredentials, request: Request) {
  const pool = connect(url);
  try {
    await runMigrations(pool, "inbox", [adminMigration("inbox")]);
    const auth = createAdminAuth(pool, { ...credentials, namespace: "inbox" });
    await auth.authorize(request, "POST");
    const bytes: Uint8Array = await readBody(request, 1024);
    const count: number = await transaction(pool, async (client) => {
      const result = await client.query<{ count: number }>("SELECT 1 AS count");
      return result.rows[0]?.count ?? 0;
    });
    return { count, bytes };
  } finally {
    await pool.end();
  }
}

type Assert<T extends true> = T;
type Options = Parameters<typeof createAdminAuth>[1];
type Method = Parameters<ReturnType<typeof createAdminAuth>["authorize"]>[1];
export type RejectsMissingNamespace = Assert<AdminCredentials extends Options ? false : true>;
export type RejectsUnsupportedMethods = Assert<"PUT" extends Method ? false : true>;
