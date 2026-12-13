import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import test from "node:test";
import type { PoolClient } from "pg";

test("completed admin recovery cannot replace a later manual password", async () => {
  const keys = ["NODE_ENV", "VALORIZA_DEV_DATABASE_URL", "DATABASE_URL", "POSTGRES_URL", "JWT_SECRET", "SESSION_SECRET", "SESSION_DAYS", "ADMIN_EMAIL"] as const;
  const previousEnv = new Map(keys.map((key) => [key, process.env[key]]));
  process.env.NODE_ENV = "test";
  process.env.VALORIZA_DEV_DATABASE_URL = "postgresql://unit-test:unit-test@127.0.0.1:1/auth_unit";
  delete process.env.DATABASE_URL;
  delete process.env.POSTGRES_URL;
  process.env.SESSION_DAYS = "30";
  if (!process.env.JWT_SECRET && !process.env.SESSION_SECRET) {
    process.env.JWT_SECRET = randomBytes(32).toString("hex");
  }

  const [{ hashPassword, verifyPassword, normalizeEmail }, { recoverPrimaryAdmin }, { closeDb }] =
    await Promise.all([
      import("../src/auth.js"),
      import("../src/primary-admin-recovery.js"),
      import("../src/db.js"),
    ]);

  const previousEmail = "previous-admin@example.invalid";
  const currentEmail = "current-admin@example.invalid";
  const configuredPassword = "original-environment-password";
  const manualPassword = "manually-updated-password";
  const account = {
    id: randomUUID(),
    email: previousEmail,
    password_hash: await hashPassword(configuredPassword),
  };
  let profileEmail = previousEmail;
  let revokedSessions = 0;

  const client = {
    async query(text: string, values: unknown[] = []) {
      if (text.includes("pg_advisory_xact_lock")) return { rows: [], rowCount: 0 };
      if (text.includes("FROM users") && text.includes("normalized_email")) {
        const requested = [normalizeEmail(String(values[0])), normalizeEmail(String(values[1]))];
        const email = normalizeEmail(account.email);
        return requested.includes(email)
          ? {
              rows: [{
                ...account,
                normalized_email: email,
              }],
              rowCount: 1,
            }
          : { rows: [], rowCount: 0 };
      }
      if (text.includes("SELECT user_id FROM user_roles")) {
        return { rows: [{ user_id: account.id }], rowCount: 1 };
      }
      if (text.includes("SELECT email FROM profiles")) {
        return { rows: [{ email: profileEmail }], rowCount: 1 };
      }
      if (text.startsWith("UPDATE users SET email=$1, password_hash=$2")) {
        account.email = String(values[0]);
        account.password_hash = String(values[1]);
        return { rows: [], rowCount: 1 };
      }
      if (text.startsWith("UPDATE profiles SET email=$1")) {
        profileEmail = String(values[0]);
        return { rows: [], rowCount: 1 };
      }
      if (text.startsWith("DELETE FROM sessions")) {
        revokedSessions += 1;
        return { rows: [], rowCount: 1 };
      }
      throw new Error(`Unexpected recovery query: ${text}`);
    },
  } as unknown as PoolClient;

  try {
    const recovery = {
      previousEmail,
      email: currentEmail,
      password: configuredPassword,
    };
    assert.equal(await recoverPrimaryAdmin(client, recovery), true);
    assert.equal(account.email, currentEmail);
    assert.equal(profileEmail, currentEmail);
    assert.equal(revokedSessions, 1);

    account.password_hash = await hashPassword(manualPassword);
    assert.equal(await recoverPrimaryAdmin(client, recovery), false);
    assert.equal(await verifyPassword(manualPassword, account.password_hash), true);
    assert.equal(await verifyPassword(configuredPassword, account.password_hash), false);
    assert.equal(revokedSessions, 1);
  } finally {
    await closeDb();
    for (const [key, value] of previousEnv) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
