import { Pool, type PoolClient } from "pg";

export function connect(url: string) {
  if (!url) throw new Error("A PostgreSQL connection URL is required");
  return new Pool({ connectionString: url });
}

export async function transaction<T>(
  pool: Pool,
  action: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await action(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
