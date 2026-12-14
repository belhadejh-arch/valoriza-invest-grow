import fs from "node:fs/promises";
import path from "node:path";
import { pool } from "./db.js";
import { dailyRewardSchemaSql } from "./daily-reward.js";
import { walletLedgerSchemaSql } from "./wallet-ledger.js";

export async function ensureWalletLedgerSchema() {
  await pool.query(walletLedgerSchemaSql);
}

export async function ensureWithdrawalAddressOwnershipSchema() {
  await pool.query(`
    CREATE INDEX IF NOT EXISTS withdrawal_addresses_canonical_owner_idx
      ON withdrawal_addresses (
        (CASE WHEN network IN ('ERC20', 'BEP20')
          THEN lower(btrim(address)) ELSE btrim(address) END),
        user_id
      );
    CREATE INDEX IF NOT EXISTS withdrawals_canonical_owner_idx
      ON withdrawals (
        (CASE WHEN network IN ('ERC20', 'BEP20')
          THEN lower(btrim(address)) ELSE btrim(address) END),
        user_id
      );
  `);
}

async function readBaselineMigration(): Promise<string> {
  const candidates = [
    path.resolve(process.cwd(), "migrations/001_init.sql"),
    path.resolve(process.cwd(), "backend/migrations/001_init.sql"),
    path.resolve(process.cwd(), ".migration-backup/backend/migrations/001_init.sql"),
    path.resolve(process.cwd(), "../.migration-backup/backend/migrations/001_init.sql"),
    path.resolve(process.cwd(), "../../.migration-backup/backend/migrations/001_init.sql"),
  ];

  for (const candidate of candidates) {
    try {
      return await fs.readFile(candidate, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  }

  throw new Error("Could not locate backend/migrations/001_init.sql.");
}

async function readTeamMilestoneMigration(): Promise<string> {
  const candidates = [
    path.resolve(process.cwd(), "migrations/004_team_milestone_claims.sql"),
    path.resolve(process.cwd(), "backend/migrations/004_team_milestone_claims.sql"),
    path.resolve(process.cwd(), ".migration-backup/backend/migrations/004_team_milestone_claims.sql"),
    path.resolve(process.cwd(), "../.migration-backup/backend/migrations/004_team_milestone_claims.sql"),
    path.resolve(process.cwd(), "../../.migration-backup/backend/migrations/004_team_milestone_claims.sql"),
  ];

  for (const candidate of candidates) {
    try {
      return await fs.readFile(candidate, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  }

  throw new Error("Could not locate backend/migrations/004_team_milestone_claims.sql.");
}

export async function ensureTeamMilestoneSchema(): Promise<void> {
  await pool.query(await readTeamMilestoneMigration());
}

export async function ensureDailyRewardSchema(): Promise<void> {
  await pool.query(dailyRewardSchemaSql);
}

export async function ensureAdminPasswordResetSchema(): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS admin_password_reset_uses (
      code_hash text PRIMARY KEY,
      consumed_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS admin_password_reset_attempts (
      attempt_key text PRIMARY KEY,
      attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
      window_started_at timestamptz NOT NULL DEFAULT now(),
      locked_until timestamptz
    );
  `);
}

export async function applySafeDatabaseSchema(): Promise<void> {
  const baselineSql = await readBaselineMigration();
  const teamMilestoneSql = await readTeamMilestoneMigration();
  const client = await pool.connect();

  try {
    await client.query("BEGIN");
    await client.query(baselineSql);
    await client.query(`
      ALTER TABLE profiles
        ADD COLUMN IF NOT EXISTS wheel_spins_available integer NOT NULL DEFAULT 0;
      ALTER TABLE profiles
        ADD COLUMN IF NOT EXISTS can_withdraw boolean NOT NULL DEFAULT true;
      ALTER TABLE notifications
        ADD COLUMN IF NOT EXISTS is_read boolean NOT NULL DEFAULT false;
    `);
    await client.query(teamMilestoneSql);
    await client.query("COMMIT");
    console.log("Safe database baseline applied; existing rows were not deleted.");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
