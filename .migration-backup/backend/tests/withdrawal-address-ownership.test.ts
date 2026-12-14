import assert from "node:assert/strict";
import test from "node:test";
import type { PoolClient } from "pg";
import {
  findOtherWithdrawalAddressOwner,
  withdrawalAddressKey,
} from "../src/withdrawal-address-ownership.js";

test("withdrawal address claims are exclusive across bindings, networks, and history", async () => {
  const records = [
    { user_id: "user-a", network: "ERC20", address: "0xAbCdEf0123456789AbCdEf0123456789AbCdEf01", source: "binding" },
    { user_id: "user-c", network: "TRC20", address: "T123456789ABCDEFGHJKLMNPQRSTUVWXYZabc", source: "history" },
  ];
  const lockKeys: string[] = [];
  const client = {
    async query(text: string, values: unknown[] = []) {
      if (text.includes("pg_advisory_xact_lock")) {
        lockKeys.push(String(values[0]));
        return { rows: [], rowCount: 1 };
      }
      assert.match(text, /FROM withdrawal_addresses/);
      assert.match(text, /UNION ALL\s+SELECT user_id FROM withdrawals/);
      assert.match(text, /lower\(btrim\(address\)\)/);
      const key = String(values[0]);
      const userId = String(values[1]);
      const owner = records.find((record) => {
        const recordKey =
          record.network === "ERC20" || record.network === "BEP20"
            ? record.address.trim().toLowerCase()
            : record.address.trim();
        return record.user_id !== userId && recordKey === key;
      });
      return { rows: owner ? [{ user_id: owner.user_id }] : [], rowCount: owner ? 1 : 0 };
    },
  } as unknown as PoolClient;

  const address = records[0].address;
  assert.equal(await findOtherWithdrawalAddressOwner(client, "user-b", "BEP20", address), "user-a");
  assert.equal(await findOtherWithdrawalAddressOwner(client, "user-a", "ERC20", address), null);
  assert.equal(
    await findOtherWithdrawalAddressOwner(client, "user-d", "TRC20", records[1].address),
    "user-c",
    "a destination in withdrawal history remains reserved for its original account",
  );
  assert.equal(
    await findOtherWithdrawalAddressOwner(client, "user-d", "TRC20", records[1].address.toLowerCase()),
    null,
    "TRC20 address matching is case-sensitive",
  );
  assert.equal(
    withdrawalAddressKey("ERC20", ` ${address.toUpperCase()} `),
    withdrawalAddressKey("BEP20", address),
    "EVM address casing and whitespace must not bypass the cross-account check",
  );
  assert.equal(
    withdrawalAddressKey("TRC20", "TExampleCaseSensitive"),
    "TExampleCaseSensitive",
    "Base58-style TRC20 addresses remain case-sensitive",
  );
  assert.deepEqual(lockKeys, [
    `withdrawal-address:${withdrawalAddressKey("BEP20", address)}`,
    `withdrawal-address:${withdrawalAddressKey("ERC20", address)}`,
    `withdrawal-address:${withdrawalAddressKey("TRC20", records[1].address)}`,
    `withdrawal-address:${withdrawalAddressKey("TRC20", records[1].address.toLowerCase())}`,
  ]);
});
