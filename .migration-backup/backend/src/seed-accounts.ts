import type { PoolClient } from "pg";

/** Create seed identities only when absent; existing credentials belong to users. */
export async function ensureSeedAccount(
  client: PoolClient,
  email: string,
  passwordHash: string,
): Promise<string> {
  const inserted = await client.query<{ id: string }>(
    `INSERT INTO users (email, password_hash) VALUES ($1, $2)
     ON CONFLICT (email) DO NOTHING
     RETURNING id`,
    [email, passwordHash],
  );
  if (inserted.rows[0]?.id) return inserted.rows[0].id;

  const existing = await client.query<{ id: string }>(
    "SELECT id FROM users WHERE email=$1 FOR UPDATE",
    [email],
  );
  if (existing.rows.length !== 1) {
    throw new Error("Seed account conflict could not be resolved to exactly one user.");
  }
  return existing.rows[0].id;
}
