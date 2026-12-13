import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import type { PoolClient } from "pg";
import { ensureSeedAccount } from "../src/seed-accounts.js";

test("seeding creates missing identities without replacing changed passwords", async () => {
  const accounts = new Map<string, { id: string; passwordHash: string }>();
  const client = {
    async query(text: string, values: unknown[] = []) {
      const email = String(values[0]);
      if (text.includes("INSERT INTO users")) {
        if (accounts.has(email)) return { rows: [], rowCount: 0 };
        const record = { id: randomUUID(), passwordHash: String(values[1]) };
        accounts.set(email, record);
        return { rows: [{ id: record.id }], rowCount: 1 };
      }
      if (text.includes("SELECT id FROM users")) {
        const account = accounts.get(email);
        return {
          rows: account ? [{ id: account.id }] : [],
          rowCount: account ? 1 : 0,
        };
      }
      throw new Error(`Unexpected seed account query: ${text}`);
    },
  } as unknown as PoolClient;

  const existingEmail = "changed-user@example.invalid";
  const existing = { id: randomUUID(), passwordHash: "hash-from-manual-password-change" };
  accounts.set(existingEmail, existing);

  const existingId = await ensureSeedAccount(client, existingEmail, "old-environment-password-hash");
  assert.equal(existingId, existing.id);
  assert.equal(accounts.get(existingEmail)?.passwordHash, existing.passwordHash);

  const newEmail = "new-seed-user@example.invalid";
  const newId = await ensureSeedAccount(client, newEmail, "initial-seed-password-hash");
  assert.ok(newId);
  assert.equal(accounts.get(newEmail)?.passwordHash, "initial-seed-password-hash");
});
