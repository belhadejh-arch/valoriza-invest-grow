import type { PoolClient } from "pg";

export function withdrawalAddressKey(network: string, address: string): string {
  const trimmed = address.trim();
  return network === "ERC20" || network === "BEP20" ? trimmed.toLowerCase() : trimmed;
}

/**
 * Serialize address claims, then check both current bindings and withdrawal
 * history so a previously used destination cannot be claimed by another user.
 */
export async function findOtherWithdrawalAddressOwner(
  client: PoolClient,
  userId: string,
  network: string,
  address: string,
): Promise<string | null> {
  const key = withdrawalAddressKey(network, address);
  await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [
    `withdrawal-address:${key}`,
  ]);

  const result = await client.query<{ user_id: string }>(
    `SELECT user_id FROM withdrawal_addresses
     WHERE user_id <> $2
       AND CASE WHEN network IN ('ERC20', 'BEP20')
         THEN lower(btrim(address)) ELSE btrim(address) END = $1
     UNION ALL
     SELECT user_id FROM withdrawals
     WHERE user_id <> $2
       AND CASE WHEN network IN ('ERC20', 'BEP20')
         THEN lower(btrim(address)) ELSE btrim(address) END = $1
     LIMIT 1`,
    [key, userId],
  );
  return result.rows[0]?.user_id ?? null;
}
