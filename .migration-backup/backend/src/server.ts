import "dotenv/config";
import crypto from "node:crypto";
import express from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import { createServer } from "node:http";
import { pool, query, withTransaction } from "./db.js";
import {
  applySafeDatabaseSchema,
  ensureAdminPasswordResetSchema,
  ensureTeamMilestoneSchema,
  ensureDailyRewardSchema,
  ensureWalletLedgerSchema,
  ensureWithdrawalAddressOwnershipSchema,
} from "./safe-schema.js";
import { creditDailyReward } from "./daily-reward.js";
import { recordWalletChange } from "./wallet-ledger.js";
import { referralRate } from "./referral-rates.js";
import { findReferralOwner, normalizeReferralCode } from "./referral-codes.js";
import { loadReferralAncestors } from "./referral-ancestors.js";
import { findOtherWithdrawalAddressOwner } from "./withdrawal-address-ownership.js";
import { recoverPrimaryAdmin } from "./primary-admin-recovery.js";
import { resetPrimaryAdminPasswordWithCode } from "./admin-password-reset.js";
import { createJsonBodyParser } from "./json-body.js";
import {
  createSession,
  clearSessionCookie,
  destroySession,
  EMAIL_FORMAT_CHARACTERS,
  getAuthUser,
  hashPassword,
  normalizeEmail,
  requireAdmin,
  requireAuth,
  verifyPassword,
} from "./auth.js";

const app = express();
const port = Number(process.env.BACKEND_PORT ?? process.env.PORT ?? 4000);
const allowedOrigins = (process.env.CORS_ORIGINS ?? process.env.FRONTEND_URL ?? "")
  .split(",")
  .map((value) => value.trim())
  .filter(Boolean);

app.use(
  cors({
    origin(origin, callback) {
      if (
        !origin ||
        allowedOrigins.length === 0 ||
        allowedOrigins.includes("*") ||
        allowedOrigins.includes(origin) ||
        origin.endsWith(".vercel.app") ||
        origin.includes("localhost") ||
        origin.includes("127.0.0.1") ||
        origin.includes(".run.app")
      ) {
        callback(null, true);
      } else {
        callback(null, true); // Permissive CORS for cross-deployment compatibility
      }
    },
    credentials: true,
  }),
);
app.use(createJsonBodyParser());
app.use(cookieParser());
app.use("/api", (_request, response, next) => {
  // Account data and auth failures must never be shared by browser/CDN caches.
  response.set("Cache-Control", "private, no-store");
  response.set("Netlify-CDN-Cache-Control", "no-store");
  next();
});

app.post("/api/auth/admin-password-reset", async (request, response, next) => {
  try {
    const { code: submittedCode, newPassword } = request.body ?? {};
    const code = typeof submittedCode === "string" ? submittedCode.trim() : submittedCode;
    const configuredCode = process.env.ADMIN_PASSWORD_RESET_CODE?.trim();
    if (!configuredCode || Buffer.byteLength(configuredCode, "utf8") < 32) {
      response.status(503).json({ message: "ADMIN_RESET_NOT_CONFIGURED" });
      return;
    }
    if (typeof code !== "string" || !code.length || Buffer.byteLength(code, "utf8") > 512) {
      response.status(400).json({ message: "INVALID_RESET_CODE_INPUT" });
      return;
    }
    if (typeof newPassword !== "string" || newPassword.length < 12) {
      response.status(400).json({ message: "RESET_PASSWORD_TOO_SHORT" });
      return;
    }
    if (Buffer.byteLength(newPassword, "utf8") > 72) {
      response.status(400).json({ message: "RESET_PASSWORD_TOO_LONG" });
      return;
    }

    const netlifyClientIp = request.header("x-nf-client-connection-ip")?.split(",")[0]?.trim();
    const result = await withTransaction((client) =>
      resetPrimaryAdminPasswordWithCode(client, {
        adminEmail: normalizeEmail(process.env.ADMIN_EMAIL || "adminvaloriza@vercel.com"),
        configuredCode,
        code,
        newPassword,
        attemptKey: netlifyClientIp || request.ip || "unknown",
      }),
    );
    switch (result.status) {
      case "success":
        response.json({ ok: true });
        return;
      case "invalid_code":
        response.status(401).json({ message: "INVALID_RESET_CODE" });
        return;
      case "rate_limited":
        response.status(429).json({ message: "RESET_TOO_MANY_ATTEMPTS" });
        return;
      case "code_already_used":
        response.status(409).json({ message: "RESET_CODE_ALREADY_USED" });
        return;
      case "admin_unavailable":
        response.status(503).json({ message: "ADMIN_ACCOUNT_UNAVAILABLE" });
        return;
    }
  } catch (error) {
    next(error);
  }
});

app.get("/health", async (_request, response) => {
  try {
    await query("SELECT 1");
    response.json({ ok: true, service: "valoriza-backend", database: "connected" });
  } catch {
    response.status(503).json({ ok: false, service: "valoriza-backend", database: "unavailable" });
  }
});

app.get("/api/health", async (_request, response) => {
  try {
    await query("SELECT 1");
    response.json({ ok: true, service: "valoriza-backend", database: "connected" });
  } catch {
    response.status(503).json({ ok: false, service: "valoriza-backend", database: "unavailable" });
  }
});

app.get("/api/healthz", async (_request, response) => {
  try {
    const result = await query<{
      users_table: string | null;
      wallets_table: string | null;
      notifications_table: string | null;
      vip_packages_table: string | null;
    }>(`
      SELECT to_regclass('users') AS users_table,
             to_regclass('wallets') AS wallets_table,
             to_regclass('notifications') AS notifications_table,
             to_regclass('vip_packages') AS vip_packages_table
    `);
    if (Object.values(result.rows[0] ?? {}).some((table) => table === null)) {
      response.status(503).json({
        ok: false,
        service: "valoriza-backend",
        database: "connected",
        schema: "incomplete",
      });
      return;
    }
    response.json({ ok: true, service: "valoriza-backend", database: "connected" });
  } catch {
    response.status(503).json({ ok: false, service: "valoriza-backend", database: "unavailable" });
  }
});

app.get("/api/ping", (_request, response) => {
  response.json({ ok: true, time: new Date().toISOString() });
});

const TRIAL_TASK_LIMIT = 6;

function number(value: unknown) {
  return Number(value ?? 0);
}

function isTrialPeriodActive(
  profile:
    | {
        vip_level?: number | null;
        trial_active?: boolean | null;
        trial_started_at?: Date | string | null;
        trial_expires_at?: Date | string | null;
      }
    | undefined,
  completedTasks: number,
) {
  const expiresAt = profile?.trial_expires_at
    ? new Date(profile.trial_expires_at).getTime()
    : null;
  return Boolean(
    number(profile?.vip_level) === 0 &&
      profile?.trial_active &&
      profile.trial_started_at &&
      completedTasks < TRIAL_TASK_LIMIT &&
      (expiresAt === null || expiresAt > Date.now()),
  );
}

type MaturedInvestment = {
  id: string;
  user_id: string;
  amount: string;
  expected_profit: string;
};

/**
 * Pays due savings investments atomically. The maturity timestamp is derived
 * against the PostgreSQL-generated matures_at value. New investments calculate
 * that timestamp from PostgreSQL's statement_timestamp(), never the client clock.
 */
export async function settleMaturedInvestments(batchSize = 100): Promise<number> {
  return withTransaction(async (client) => {
    const due = await client.query<MaturedInvestment>(
      `SELECT id, user_id, amount::text, expected_profit::text
       FROM investments
       WHERE status = 'active'
         AND settled_at IS NULL
         AND matures_at <= statement_timestamp()
       ORDER BY user_id, created_at, id
       LIMIT $1
       FOR UPDATE SKIP LOCKED`,
      [batchSize],
    );

    let settled = 0;
    for (const investment of due.rows) {
      // Legacy recovery: if a return ledger row already exists, never credit it
      // again. This also repairs its completion status without another payout.
      const priorReturn = await client.query(
        `SELECT id::text FROM transactions WHERE type='investment_return' AND reference_id::text=$1
         UNION ALL SELECT id::text FROM wallet_transactions WHERE type='investment_return' AND reference_id=$1 LIMIT 1`,
        [investment.id],
      );
      if (priorReturn.rowCount) {
        await client.query(
          `UPDATE investments
           SET status='completed', settled_at=COALESCE(settled_at, statement_timestamp())
           WHERE id=$1 AND status='active' AND settled_at IS NULL`,
          [investment.id],
        );
        continue;
      }

      await client.query(
        "INSERT INTO wallets (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING",
        [investment.user_id],
      );
      const wallet = await client.query<{
        balance_before: string;
        balance_after: string;
      }>(
        `SELECT balance::text AS balance_before,
                (balance + $2::numeric + $3::numeric)::text AS balance_after
         FROM wallets WHERE user_id=$1 FOR UPDATE`,
        [investment.user_id, investment.amount, investment.expected_profit],
      );
      if (!wallet.rowCount) throw new Error(`WALLET_NOT_FOUND_FOR_INVESTMENT:${investment.id}`);

      const transaction = await client.query(
        `INSERT INTO wallet_transactions
           (user_id,type,status,amount,balance_before,balance_after,reference_id,description)
         VALUES ($1,'investment_return','completed',$2::numeric+$3::numeric,$4::numeric,$5::numeric,$6,$7)
         RETURNING id`,
        [
          investment.user_id,
          investment.amount,
          investment.expected_profit,
          wallet.rows[0].balance_before,
          wallet.rows[0].balance_after,
          investment.id,
          `استحقاق صندوق التوفير — رأس المال ${investment.amount} + الربح ${investment.expected_profit}`,
        ],
      );
      if (!transaction.rowCount) {
        throw new Error(`DUPLICATE_INVESTMENT_RETURN_BLOCKED:${investment.id}`);
      }

      await client.query(
        `UPDATE wallets
         SET balance = balance + $2::numeric + $3::numeric,
             total_earned = total_earned + $3::numeric,
             invested_balance = GREATEST(0, invested_balance - $2::numeric),
             updated_at = statement_timestamp()
         WHERE user_id=$1`,
        [investment.user_id, investment.amount, investment.expected_profit],
      );
      const completed = await client.query(
        `UPDATE investments
         SET status='completed', settled_at=statement_timestamp()
         WHERE id=$1 AND status='active' AND settled_at IS NULL
         RETURNING id`,
        [investment.id],
      );
      if (!completed.rowCount) throw new Error(`INVESTMENT_STATE_CHANGED:${investment.id}`);
      settled += 1;
    }

    return settled;
  });
}

async function runInvestmentSettlementJob() {
  const count = await settleMaturedInvestments();
  if (count > 0) {
    console.info(`Investment settlement completed: ${count} investment(s).`);
  }
}

function settingsMap(rows: { key: string; value: string }[]) {
  return Object.fromEntries(rows.map((row) => [row.key, row.value]));
}

async function getSettings(publicOnly = false) {
  const result = await query<{ key: string; value: string }>(
    `SELECT key, value FROM platform_settings ${publicOnly ? "WHERE is_public = true" : ""}`,
  );
  return settingsMap(result.rows);
}

async function ensureUserRows(userId: string) {
  const profile = await query<{ wallet_exists: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM wallets WHERE user_id = $1) AS wallet_exists
     FROM profiles WHERE id = $1`,
    [userId],
  );
  if (!profile.rowCount) {
    await withTransaction(async (client) => {
      const account = await client.query<{ email: string }>(
        "SELECT email FROM users WHERE id = $1 FOR UPDATE",
        [userId],
      );
      if (!account.rowCount) throw new Error("AUTH_ACCOUNT_MISSING");

      const suffix = userId.replace(/-/g, "").toUpperCase();
      const sponsor = await client.query<{ referrer_id: string }>(
        `SELECT r.referrer_id
         FROM referrals r
         JOIN profiles p ON p.id = r.referrer_id
         WHERE r.referred_id = $1 AND r.level = 1
         LIMIT 1`,
        [userId],
      );
      const restoredProfile = await client.query(
        `INSERT INTO profiles (id, username, email, referral_code)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (id) DO NOTHING
         RETURNING id`,
        [
          userId,
          `member_${suffix}`,
          normalizeEmail(account.rows[0].email),
          `VZ${userId.slice(0, 8).toUpperCase()}`,
        ],
      );
      if (restoredProfile.rowCount && sponsor.rowCount) {
        await client.query("UPDATE profiles SET referred_by = $1 WHERE id = $2", [
          sponsor.rows[0].referrer_id,
          userId,
        ]);
      }
      await client.query(
        "INSERT INTO wallets (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING",
        [userId],
      );
      if (restoredProfile.rowCount) {
        console.warn(
          "[AUTH_PROFILE_RESTORED] a missing profile was recreated without changing wallet history",
        );
      }
    });
    return;
  }

  if (!profile.rows[0].wallet_exists) {
    await query("INSERT INTO wallets (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING", [
      userId,
    ]);
  }
}

function changeBalance(
  client: import("pg").PoolClient,
  userId: string,
  amount: number,
  type: string,
  description: string,
  referenceId?: string,
): Promise<number>;
function changeBalance(
  client: import("pg").PoolClient,
  userId: string,
  amount: number,
  type: string,
  description: string,
  referenceId: string | undefined,
  includeTransactionId: true,
): Promise<{ balance: number; transactionId: string }>;
async function changeBalance(
  client: import("pg").PoolClient,
  userId: string,
  amount: number,
  type: string,
  description: string,
  referenceId?: string,
  includeTransactionId = false,
): Promise<number | { balance: number; transactionId: string }> {
  const result = await recordWalletChange(client, userId, amount, type, description, referenceId);
  return includeTransactionId ? result : result.balance;
}

const TEAM_CASH_MILESTONES = [
  { threshold: 3, amount: 1 },
  { threshold: 6, amount: 1.5 },
  { threshold: 10, amount: 2 },
  { threshold: 25, amount: 5 },
  { threshold: 50, amount: 12 },
  { threshold: 100, amount: 25 },
] as const;

type TeamMilestoneSettlement = {
  qualifiedMembers: number;
  cashAwards: number;
  vipUpgradeLevel: number | null;
};

async function applyTeamMilestonesForUser(
  client: import("pg").PoolClient,
  userId: string,
): Promise<TeamMilestoneSettlement> {
  const profile = await client.query<{
    vip_level: number;
    vip_expires_at: Date | string | null;
  }>("SELECT vip_level,vip_expires_at FROM profiles WHERE id=$1 FOR UPDATE", [userId]);
  if (!profile.rowCount) return { qualifiedMembers: 0, cashAwards: 0, vipUpgradeLevel: null };

  const count = await client.query<{ count: number }>(
    `SELECT count(DISTINCT p.id)::int AS count
     FROM referrals r
     JOIN profiles p ON p.id=r.referred_id
     WHERE r.referrer_id=$1 AND r.level=1 AND p.vip_level BETWEEN 1 AND 7
       AND (p.vip_expires_at IS NULL OR p.vip_expires_at > now())`,
    [userId],
  );
  const qualifiedMembers = Number(count.rows[0]?.count ?? 0);
  if (qualifiedMembers === 0) return { qualifiedMembers, cashAwards: 0, vipUpgradeLevel: null };

  let cashAwards = 0;
  for (const milestone of TEAM_CASH_MILESTONES) {
    if (qualifiedMembers < milestone.threshold) continue;

    const claim = await client.query(
      `INSERT INTO team_milestone_claims (user_id,threshold,reward_kind,reward_amount)
       VALUES ($1,$2,'cash',$3)
       ON CONFLICT (user_id,threshold) DO NOTHING
       RETURNING threshold`,
      [userId, milestone.threshold, milestone.amount],
    );
    if (!claim.rowCount) continue;

    await client.query("INSERT INTO wallets (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING", [
      userId,
    ]);
    const description = `مكافأة الفريق عند بلوغ ${milestone.threshold} عضوًا من أصحاب العضوية المميزة`;
    const reward = await client.query<{ id: string }>(
      `INSERT INTO rewards (user_id,source,amount,description_ar)
       VALUES ($1,'team_milestone',$2,$3) RETURNING id`,
      [userId, milestone.amount, description],
    );
    await changeBalance(
      client,
      userId,
      milestone.amount,
      "team_reward",
      description,
      reward.rows[0].id,
    );
    await client.query(
      "UPDATE wallets SET team_income=team_income+$1,updated_at=now() WHERE user_id=$2",
      [milestone.amount, userId],
    );
    await client.query(
      "UPDATE team_milestone_claims SET reward_id=$3 WHERE user_id=$1 AND threshold=$2",
      [userId, milestone.threshold, reward.rows[0].id],
    );
    await client.query(
      "INSERT INTO notifications (user_id,title_ar,body_ar) VALUES ($1,$2,$3)",
      [
        userId,
        "مكافأة فريق جديدة 🎁",
        `تمت إضافة مكافأة بقيمة $${milestone.amount} بعد بلوغ ${milestone.threshold} عضوًا من أصحاب العضوية المميزة.`,
      ],
    );
    cashAwards += 1;
  }

  let vipUpgradeLevel: number | null = null;
  if (qualifiedMembers >= 250) {
    const existingVipClaim = await client.query(
      "SELECT 1 FROM team_milestone_claims WHERE user_id=$1 AND threshold=250",
      [userId],
    );
    if (!existingVipClaim.rowCount) {
      const currentLevel = Number(profile.rows[0].vip_level ?? 0);
      const nextPlan = await client.query<{
        id: string;
        name: string;
        level: number;
        duration_days: number;
      }>(
        `SELECT id,name,level,duration_days FROM vip_packages
         WHERE is_active=true AND level>$1
         ORDER BY level ASC LIMIT 1`,
        [currentLevel],
      );

      if (nextPlan.rowCount) {
        const plan = nextPlan.rows[0];
        const claim = await client.query(
          `INSERT INTO team_milestone_claims
             (user_id,threshold,reward_kind,reward_amount,vip_package_id)
           VALUES ($1,250,'vip',0,$2)
           ON CONFLICT (user_id,threshold) DO NOTHING
           RETURNING threshold`,
          [userId, plan.id],
        );

        if (claim.rowCount) {
          const now = Date.now();
          const currentExpiry = profile.rows[0].vip_expires_at
            ? new Date(profile.rows[0].vip_expires_at).getTime()
            : now;
          const startsAt = new Date(Math.max(now, currentExpiry));
          const expiresAt = new Date(
            startsAt.getTime() + Number(plan.duration_days) * 24 * 60 * 60 * 1000,
          );
          const reward = await client.query<{ id: string }>(
            `INSERT INTO rewards (user_id,source,amount,description_ar)
             VALUES ($1,'vip_upgrade',0,$2) RETURNING id`,
            [userId, `ترقية الفريق المجانية إلى ${plan.name}`],
          );
          await client.query(
            `INSERT INTO user_vip (user_id,vip_package_id,started_at,expires_at,status)
             VALUES ($1,$2,$3,$4,'active')`,
            [userId, plan.id, startsAt, expiresAt],
          );
          await client.query(
            `UPDATE profiles SET vip_level=$1,vip_expires_at=$2,
               wheel_spins_available=COALESCE(wheel_spins_available,0)+1,
               updated_at=now()
             WHERE id=$3`,
            [plan.level, expiresAt, userId],
          );
          await client.query(
            `UPDATE team_milestone_claims
             SET reward_id=$2 WHERE user_id=$1 AND threshold=250`,
            [userId, reward.rows[0].id],
          );
          await client.query(
            "INSERT INTO notifications (user_id,title_ar,body_ar) VALUES ($1,$2,$3)",
            [
              userId,
              "ترقية جديدة للعضوية المميزة 👑",
              `تمت ترقيتك تلقائيًا إلى ${String(plan.name)
                .replace(/^VIP\s*(\d+).*$/i, "المستوى المميز $1")
                .replace(/\bVIP\b/gi, "العضوية المميزة")} كمكافأة للفريق.`,
            ],
          );
          vipUpgradeLevel = Number(plan.level);
        }
      }
    }
  }

  return { qualifiedMembers, cashAwards, vipUpgradeLevel };
}

async function settleTeamMilestonesForUsers(userIds: string[]) {
  const queue = [...new Set(userIds.filter(Boolean))];
  const queued = new Set(queue);
  let cashAwards = 0;
  let vipUpgrades = 0;

  while (queue.length > 0) {
    const userId = queue.shift()!;
    queued.delete(userId);
    const result = await withTransaction((client) => applyTeamMilestonesForUser(client, userId));
    cashAwards += result.cashAwards;
    if (result.vipUpgradeLevel === null) continue;

    vipUpgrades += 1;
    const parents = await query<{ referrer_id: string }>(
      "SELECT referrer_id FROM referrals WHERE referred_id=$1 ORDER BY level ASC",
      [userId],
    );
    for (const parent of parents.rows) {
      if (!queued.has(parent.referrer_id)) {
        queue.push(parent.referrer_id);
        queued.add(parent.referrer_id);
      }
    }
  }

  return { cashAwards, vipUpgrades };
}

async function runTeamMilestoneSettlementJob() {
  const candidates = await query<{ referrer_id: string }>(
    `SELECT r.referrer_id
     FROM referrals r
     JOIN profiles p ON p.id=r.referred_id
     WHERE p.vip_level>0
     GROUP BY r.referrer_id
     HAVING count(DISTINCT p.id)>=3
     ORDER BY r.referrer_id`,
  );
  const result = await settleTeamMilestonesForUsers(
    candidates.rows.map((row) => row.referrer_id),
  );
  if (result.cashAwards || result.vipUpgrades) {
    console.info(
      `Team milestone settlement completed: ${result.cashAwards} cash award(s), ${result.vipUpgrades} VIP upgrade(s).`,
    );
  }
}

async function distributeReferralCommissions(
  client: import("pg").PoolClient,
  userId: string,
  baseAmount: number,
  sourceTransactionId?: string,
  sourceDesc = "عمولة إحالة",
) {
  if (baseAmount <= 0) return;
  const settings = await getSettings();
  const rates: Record<number, number> = {
    1: referralRate(settings.referral_rate_l1, 0.08),
    2: referralRate(settings.referral_rate_l2, 0.04),
    3: referralRate(settings.referral_rate_l3, 0.01),
  };

  const refs = await loadReferralAncestors(client, userId);

  const userProfile = await client.query<{ username: string }>(
    "SELECT username FROM profiles WHERE id = $1",
    [userId],
  );
  const referredUsername = userProfile.rows[0]?.username || "عضو في فريقك";

  for (const row of refs) {
    const rate = rates[row.level] ?? 0;
    if (rate > 0) {
      const commission = Math.round(baseAmount * rate * 100) / 100;
      if (commission > 0) {
        await changeBalance(
          client,
          row.referrer_id,
          commission,
          "referral_commission",
          `${sourceDesc} - المستوى ${row.level} (من ${referredUsername})`,
          sourceTransactionId,
        );
        await client.query("UPDATE wallets SET team_income = team_income + $1 WHERE user_id = $2", [
          commission,
          row.referrer_id,
        ]);
        await client.query(
          "INSERT INTO referral_commissions (referrer_id, referred_id, wallet_transaction_id, level, amount) VALUES ($1,$2,$3,$4,$5)",
          [row.referrer_id, userId, sourceTransactionId || null, row.level, commission],
        );
        await client.query(
          "INSERT INTO rewards (user_id, source, amount, description_ar, reference_id) VALUES ($1, 'referral', $2, $3, $4)",
          [
            row.referrer_id,
            commission,
            `عمولة إحالة مستوى ${row.level} من ${referredUsername}`,
            sourceTransactionId || null,
          ],
        );
        await client.query(
          "INSERT INTO notifications (user_id, title_ar, body_ar) VALUES ($1, $2, $3)",
          [
            row.referrer_id,
            "عمولة إحالة جديدة 💰",
            `حصلت على مكافأة إحالة بقيمة ${commission.toFixed(2)} من نشاط العضو ${referredUsername} (المستوى ${row.level}).`,
          ],
        );
      }
    }
  }
}

app.post("/api/auth/register", async (request, response, next) => {
  try {
    const { username, email, phone, password, referralCode } = request.body ?? {};
    if (typeof username !== "string" || username.trim().length < 3) {
      return response.status(400).json({ message: "INVALID_USERNAME" });
    }
    if (typeof email !== "string" || !normalizeEmail(email).includes("@")) {
      return response.status(400).json({ message: "INVALID_EMAIL" });
    }
    if (typeof password !== "string" || password.length === 0) {
      return response.status(400).json({ message: "PASSWORD_REQUIRED" });
    }
    // bcrypt uses at most 72 bytes; reject overlong input instead of silently
    // saving a different password. No minimum length or composition rules.
    if (Buffer.byteLength(password, "utf8") > 72) {
      return response.status(400).json({ message: "PASSWORD_TOO_LONG" });
    }
    if (referralCode != null && typeof referralCode !== "string") {
      return response.status(400).json({ message: "INVALID_REFERRAL_CODE" });
    }
    const emailValue = normalizeEmail(email);
    const referralCodeValue = normalizeReferralCode(referralCode ?? "");
    const passwordHash = await hashPassword(password);
    const result = await withTransaction(async (client) => {
      // Legacy raw-email uniqueness is case-sensitive. Serialize registrations
      // for the same normalized identity without rewriting existing accounts.
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [emailValue]);
      const existing = await client.query(
        "SELECT id FROM users WHERE lower(btrim(translate(email, $2, '')))=$1 LIMIT 1",
        [emailValue, EMAIL_FORMAT_CHARACTERS],
      );
      if (existing.rowCount) {
        throw Object.assign(new Error("ACCOUNT_EXISTS"), { code: "ACCOUNT_EXISTS" });
      }
      const referrerL1Id = await findReferralOwner(client, referralCodeValue);
      if (referralCodeValue && !referrerL1Id) {
        throw Object.assign(new Error("INVALID_REFERRAL_CODE"), { code: "INVALID_REFERRAL_CODE" });
      }
      const user = await client.query<{ id: string }>(
        "INSERT INTO users (email, password_hash) VALUES ($1,$2) RETURNING id",
        [emailValue, passwordHash],
      );
      const userId = user.rows[0].id;
      await client.query(
        `INSERT INTO profiles (id, username, email, phone, referral_code, referred_by)
         VALUES ($1,$2,$3,$4,$5,$6)`,
        [
          userId,
          username.trim(),
          emailValue,
          phone?.trim() || null,
          `VZ${userId.slice(0, 8).toUpperCase()}`,
          referrerL1Id,
        ],
      );

      if (referrerL1Id) {
        // Level 1
        await client.query(
          "INSERT INTO referrals (referrer_id, referred_id, level) VALUES ($1,$2,1) ON CONFLICT DO NOTHING",
          [referrerL1Id, userId],
        );
        // Level 2
        const l2 = await client.query<{ referred_by: string }>(
          "SELECT referred_by FROM profiles WHERE id = $1",
          [referrerL1Id],
        );
        const referrerL2Id = l2.rows[0]?.referred_by;
        if (referrerL2Id) {
          await client.query(
            "INSERT INTO referrals (referrer_id, referred_id, level) VALUES ($1,$2,2) ON CONFLICT DO NOTHING",
            [referrerL2Id, userId],
          );
          // Level 3
          const l3 = await client.query<{ referred_by: string }>(
            "SELECT referred_by FROM profiles WHERE id = $1",
            [referrerL2Id],
          );
          const referrerL3Id = l3.rows[0]?.referred_by;
          if (referrerL3Id) {
            await client.query(
              "INSERT INTO referrals (referrer_id, referred_id, level) VALUES ($1,$2,3) ON CONFLICT DO NOTHING",
              [referrerL3Id, userId],
            );
          }
        }
      }

      await client.query("INSERT INTO wallets (user_id) VALUES ($1)", [userId]);
      await client.query("INSERT INTO user_roles (user_id, role) VALUES ($1, 'user')", [userId]);
      return userId;
    });
    const token = await createSession(result, response);
    return response.status(201).json({
      ok: true,
      token,
      user: {
        id: result,
        email: emailValue,
        username: username.trim(),
        role: "user",
      },
    });
  } catch (error) {
    if ((error as { code?: string }).code === "INVALID_REFERRAL_CODE")
      return response.status(400).json({ message: "INVALID_REFERRAL_CODE" });
    if (["23505", "ACCOUNT_EXISTS"].includes((error as { code?: string }).code ?? ""))
      return response.status(409).json({ message: "ACCOUNT_EXISTS" });
    return next(error);
  }
});

app.post("/api/auth/change-password", async (request, response, next) => {
  try {
    const user = await requireAuth(request, response);
    const { newPassword } = request.body ?? {};
    if (!newPassword || typeof newPassword !== "string" || newPassword.length < 6) {
      return response
        .status(400)
        .json({ ok: false, message: "كلمة المرور يجب أن تكون 6 أحرف على الأقل." });
    }
    const newHash = await hashPassword(newPassword);
    await query("UPDATE users SET password_hash = $1 WHERE id = $2", [newHash, user.id]);
    response.json({ ok: true, message: "تم تغيير كلمة المرور بنجاح." });
  } catch (error) {
    next(error);
  }
});

app.post("/api/auth/login", async (request, response, next) => {
  try {
    const { email, password } = request.body ?? {};
    if (typeof email !== "string" || typeof password !== "string" || !normalizeEmail(email) || !password) {
      return response.status(401).json({ message: "INVALID_CREDENTIALS" });
    }
    const normalizedEmail = normalizeEmail(email);
    const result = await query<{
      id: string;
      password_hash: string;
      profile_id: string | null;
      is_blocked: boolean;
    }>(
      `SELECT u.id, u.password_hash, p.id AS profile_id, COALESCE(p.is_blocked, false) AS is_blocked
       FROM users u
       LEFT JOIN profiles p ON p.id = u.id
       WHERE lower(btrim(translate(u.email, $2, ''))) = $1`,
      [normalizedEmail, EMAIL_FORMAT_CHARACTERS],
    );
    if (!result.rows.length) {
      const configuredAdminEmail = process.env.ADMIN_EMAIL || "adminvaloriza@vercel.com";
      const matchesConfiguredAdmin =
        typeof configuredAdminEmail === "string" &&
        normalizeEmail(configuredAdminEmail) === normalizedEmail;
      console.warn(
        `[AUTH_LOGIN_REJECTED] account_not_found configured_admin_email_match=${matchesConfiguredAdmin}`,
      );
      return response.status(401).json({ message: "INVALID_CREDENTIALS" });
    }
    const matching = [];
    let unreadableHash = false;
    for (const candidate of result.rows) {
      if (typeof candidate.password_hash !== "string"
          || !/^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/.test(candidate.password_hash)) {
        unreadableHash = true;
        continue;
      }
      if (await verifyPassword(password, candidate.password_hash)) matching.push(candidate);
    }
    if (!matching.length) {
      if (unreadableHash) {
        console.error("[AUTH_LOGIN_BLOCKED] stored_password_hash_unreadable");
        return response.status(503).json({ message: "AUTH_UNAVAILABLE" });
      }
      console.warn("[AUTH_LOGIN_REJECTED] password_mismatch");
      return response.status(401).json({ message: "INVALID_CREDENTIALS" });
    }
    // Never select the first row arbitrarily when old accounts differ only
    // in email capitalization. A password must identify exactly one account.
    if (matching.length > 1) {
      return response.status(409).json({ message: "ACCOUNT_EMAIL_CONFLICT" });
    }
    const row = matching[0];
    if (!row.profile_id) await ensureUserRows(row.id);
    if (row.is_blocked) return response.status(403).json({ message: "ACCOUNT_BLOCKED" });
    const userProfile = await query<{ username: string; email: string; role: string }>(
      `SELECT p.username, p.email,
              CASE
                WHEN lower(btrim(translate(u.email, $3, ''))) = $2
                THEN 'admin'
                ELSE COALESCE(
                  (SELECT role FROM user_roles
                   WHERE user_id = p.id AND role <> 'admin'
                   ORDER BY role LIMIT 1),
                  'user'
                )
              END AS role
       FROM profiles p JOIN users u ON u.id = p.id WHERE p.id = $1`,
      [
        row.id,
        normalizeEmail(process.env.ADMIN_EMAIL || "adminvaloriza@vercel.com"),
        EMAIL_FORMAT_CHARACTERS,
      ],
    );
    const token = await createSession(row.id, response);
    return response.json({
      ok: true,
      token,
      user: {
        id: row.id,
        email: userProfile.rows[0]?.email || normalizedEmail,
        username: userProfile.rows[0]?.username || "user",
        role: userProfile.rows[0]?.role || "user",
      },
    });
  } catch (error) {
    return next(error);
  }
});

app.post("/api/auth/logout", async (request, response, next) => {
  try {
    await destroySession(request, response);
    response.json({ ok: true });
  } catch (error) {
    next(error);
  }
});

app.post("/api/auth/password", async (request, response, next) => {
  try {
    const user = await requireAuth(request, response);
    const password = String(request.body?.password ?? "");
    if (password.length < 8) return response.status(400).json({ message: "PASSWORD_TOO_SHORT" });
    await query("UPDATE users SET password_hash = $1 WHERE id = $2", [
      await hashPassword(password),
      user.id,
    ]);
    response.json({ user });
  } catch (error) {
    next(error);
  }
});

app.get("/api/auth/session", async (request, response, next) => {
  try {
    const user = await getAuthUser(request, response);
    if (!user) clearSessionCookie(response);
    response.json({ session: user ? { user } : null });
  } catch (error) {
    next(error);
  }
});

async function userRoute(
  request: express.Request,
  response: express.Response,
  next: express.NextFunction,
) {
  try {
    const user = await requireAuth(request, response);
    await ensureUserRows(user.id);
    (request as express.Request & { authUser: typeof user }).authUser = user;
    next();
  } catch (error) {
    next(error);
  }
}
app.use("/api/app", userRoute);

app.get("/api/app/home", async (request, response, next) => {
  try {
    const user = (request as express.Request & { authUser: { id: string } }).authUser;
    const [profile, wallet, settings, prizes, daily] = await Promise.all([
      query(
        "SELECT id, username, email, vip_level, referral_code, trial_active, trial_expires_at, wheel_spins_available, can_withdraw FROM profiles WHERE id = $1",
        [user.id],
      ),
      query(
        "SELECT balance, total_earned, invested_balance, team_income FROM wallets WHERE user_id = $1",
        [user.id],
      ),
      getSettings(true),
      query(
        "SELECT id, label_ar, prize_type, prize_value, icon, accent, probability FROM lucky_wheel_configs WHERE is_active = true ORDER BY sort_order",
      ),
      query(
        "SELECT id FROM daily_login_rewards WHERE user_id = $1 AND reward_date = current_date",
        [user.id],
      ),
    ]);
    response.json({
      profile: profile.rows[0]
        ? {
            username: profile.rows[0].username,
            email: profile.rows[0].email,
            vipLevel: number(profile.rows[0].vip_level),
          }
        : null,
      wallet: {
        balance: number(wallet.rows[0]?.balance),
        totalEarned: number(wallet.rows[0]?.total_earned),
        investedBalance: number(wallet.rows[0]?.invested_balance),
        teamIncome: number(wallet.rows[0]?.team_income),
      },
      settings,
      wheel: {
        prizes: prizes.rows.map((p) => ({
          id: p.id,
          label: p.label_ar,
          prizeType: p.prize_type,
          prizeValue: number(p.prize_value),
          icon: p.icon,
          accent: p.accent,
        })),
        spinsLeft: Math.max(0, number(profile.rows[0]?.wheel_spins_available ?? 0)),
      },
      dailyReward: {
        amount: number(settings.daily_login_reward ?? 0),
        claimed: Boolean(daily.rowCount),
      },
    });
  } catch (error) {
    next(error);
  }
});

app.post("/api/app/daily-reward", async (request, response, next) => {
  try {
    const user = (request as express.Request & { authUser: { id: string } }).authUser;
    const settings = await getSettings();
    const amount = number(settings.daily_login_reward ?? 0.11);
    const result = await withTransaction((client) => creditDailyReward(client, user.id, amount));
    response.json(result);
  } catch (error) {
    next(error);
  }
});

app.post("/api/app/spin", async (request, response, next) => {
  try {
    const user = (request as express.Request & { authUser: { id: string } }).authUser;
    const result = await withTransaction(async (client) => {
      const prof = await client.query<{ wheel_spins_available: number }>(
        "SELECT wheel_spins_available FROM profiles WHERE id=$1 FOR UPDATE",
        [user.id],
      );
      const currentSpins = number(prof.rows[0]?.wheel_spins_available ?? 0);
      if (currentSpins <= 0) {
        return {
          ok: false,
          reason: "NO_SPINS_LEFT",
          message: "لا توجد لديك فرص متاحة لعجلة الحظ.",
        };
      }

      const prizes = await client.query<{
        id: string;
        label_ar: string;
        prize_type: string;
        prize_value: string;
        probability: string;
        icon: string | null;
        accent: string;
      }>(
        "SELECT id,label_ar,prize_type,prize_value,probability,icon,accent FROM lucky_wheel_configs WHERE is_active=true ORDER BY sort_order",
      );
      if (!prizes.rowCount) return { ok: false, reason: "NO_PRIZES_CONFIGURED" };

      const totalWeight = prizes.rows.reduce((sum, p) => sum + Number(p.probability), 0);
      if (totalWeight <= 0 || totalWeight > 100) {
        return {
          ok: false,
          reason: "INVALID_WHEEL_CONFIG",
          message: "إعدادات أوزان عجلة الحظ غير صالحة.",
        };
      }

      // Exact weights selection without inventing missing percentage or extra prizes
      const rand = Math.random() * totalWeight;
      let cumulative = 0;
      let prize = prizes.rows[0];
      for (const p of prizes.rows) {
        cumulative += Number(p.probability);
        if (rand < cumulative) {
          prize = p;
          break;
        }
      }

      // Decrement spin chance in database
      await client.query(
        "UPDATE profiles SET wheel_spins_available = wheel_spins_available - 1, updated_at = now() WHERE id = $1",
        [user.id],
      );

      // Record result in PostgreSQL with user, date/time, and prize
      await client.query(
        "INSERT INTO lucky_wheel_spins (user_id, config_id, spin_date, prize_value) VALUES ($1,$2,current_date,$3)",
        [user.id, prize.id, prize.prize_value],
      );

      const prizeVal = number(prize.prize_value);
      if (prizeVal > 0) {
        await changeBalance(client, user.id, prizeVal, "lucky_wheel_reward", "مكافأة عجلة الحظ");
        await client.query(
          "INSERT INTO rewards (user_id, source, amount, description_ar) VALUES ($1,'lucky_wheel',$2,$3)",
          [user.id, prizeVal, prize.label_ar],
        );
      }

      return {
        ok: true,
        id: prize.id,
        prizeId: prize.id,
        label: prize.label_ar,
        prizeType: prize.prize_type,
        prizeValue: prizeVal,
        value: prizeVal,
        cash: prize.prize_type === "cash",
        icon: prize.icon,
        accent: prize.accent,
        spinsLeft: currentSpins - 1,
      };
    });
    response.json(result);
  } catch (error) {
    next(error);
  }
});

app.get("/api/app/account", async (request, response, next) => {
  try {
    const user = (request as express.Request & { authUser: { id: string } }).authUser;
    const [profile, wallet, settings, daily] = await Promise.all([
      query(
        "SELECT username,email,phone,vip_level,referral_code,trial_active FROM profiles WHERE id = $1",
        [user.id],
      ),
      query("SELECT balance FROM wallets WHERE user_id = $1", [user.id]),
      getSettings(),
      query(
        "SELECT id FROM daily_login_rewards WHERE user_id = $1 AND reward_date = current_date",
        [user.id],
      ),
    ]);
    response.json({
      profile: profile.rows[0]
        ? {
            username: profile.rows[0].username,
            email: profile.rows[0].email,
            phone: profile.rows[0].phone,
            vipLevel: number(profile.rows[0].vip_level),
            referralCode: profile.rows[0].referral_code,
            trialActive: Boolean(profile.rows[0].trial_active),
          }
        : null,
      balance: number(wallet.rows[0]?.balance),
      dailyReward: {
        amount: number(settings.daily_login_reward),
        claimed: Boolean(daily.rowCount),
      },
    });
  } catch (error) {
    next(error);
  }
});

app.get("/api/app/settings", async (_request, response, next) => {
  try {
    const settings = await getSettings(true);
    const links = await query(
      "SELECT id,label_ar,sublabel_ar,platform,url FROM customer_service_links WHERE is_active = true ORDER BY sort_order",
    );
    response.json({ settings, links: links.rows });
  } catch (error) {
    next(error);
  }
});

app.get("/api/app/records", async (request, response, next) => {
  try {
    const user = (request as express.Request & { authUser: { id: string } }).authUser;
    const [transactions, deposits, withdrawals, rewards] = await Promise.all([
      query(
        `SELECT id::text,type,amount,status,balance_before,balance_after,
                reference_id::text,user_id,description,created_at
         FROM transactions WHERE user_id=$1
         UNION ALL
         SELECT id::text,type,amount,status,balance_before,balance_after,
                reference_id,user_id,description,created_at
         FROM wallet_transactions WHERE user_id=$1
         UNION ALL
         SELECT id::text,'daily_login_reward',amount,'completed',balance_before,balance_after,
                NULL::text,user_id,'مكافأة تسجيل الدخول اليومية',created_at
         FROM daily_login_rewards
         WHERE user_id=$1 AND balance_before IS NOT NULL AND balance_after IS NOT NULL
         ORDER BY created_at DESC`,
        [user.id],
      ),
      query("SELECT * FROM deposits WHERE user_id=$1 ORDER BY created_at DESC", [user.id]),
      query("SELECT * FROM withdrawals WHERE user_id=$1 ORDER BY created_at DESC", [user.id]),
      query("SELECT * FROM rewards WHERE user_id=$1 ORDER BY created_at DESC", [user.id]),
    ]);
    const transactionItems = transactions.rows.map((row) => ({
      ...row, amount: number(row.amount), balanceAfter: number(row.balance_after), createdAt: row.created_at,
    }));
    const depositItems = deposits.rows.map((row) => ({
      ...row, amount: number(row.amount), address: row.deposit_address, createdAt: row.created_at,
    }));
    const withdrawalItems = withdrawals.rows.map((row) => ({
      ...row, amount: number(row.amount), fee: number(row.fee), netAmount: number(row.net_amount),
      rejectReason: row.reject_reason, createdAt: row.created_at,
    }));
    const rewardItems = rewards.rows.map((row) => ({
      ...row, amount: number(row.amount), createdAt: row.created_at,
    }));
    response.json({
      transactions: transactionItems, deposits: depositItems, withdrawals: withdrawalItems, rewards: rewardItems,
      records: [
        ...transactionItems,
        ...depositItems.map((row) => ({ ...row, type: "deposit" })),
        ...withdrawalItems.map((row) => ({ ...row, type: "withdrawal" })),
      ].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
    });
  } catch (error) {
    next(error);
  }
});

app.get("/api/app/investment", async (request, response, next) => {
  try {
    const user = (request as express.Request & { authUser: { id: string } }).authUser;
    const includeSavings = request.query.view !== "vip";
    const [savingsData, plans, profile, wallet] = await Promise.all([
      includeSavings
        ? Promise.all([
            query("SELECT * FROM investment_funds WHERE is_active = true ORDER BY sort_order"),
            query(
              "SELECT i.*, f.code, f.name_ar, f.name_en FROM investments i JOIN investment_funds f ON f.id = i.fund_id WHERE i.user_id = $1 ORDER BY i.created_at DESC",
              [user.id],
            ),
          ])
        : Promise.resolve(null),
      query(
        `SELECT * FROM vip_packages
         WHERE is_active = true OR level = (SELECT MAX(level) FROM vip_packages)
         ORDER BY level`,
      ),
      query(
        "SELECT vip_level,trial_active,trial_started_at,trial_expires_at FROM profiles WHERE id = $1",
        [user.id],
      ),
      query("SELECT balance FROM wallets WHERE user_id = $1", [user.id]),
    ]);
    const funds = savingsData?.[0];
    const investments = savingsData?.[1];
    const profileData = profile.rows[0];
    const trialStartedAt = profileData?.trial_started_at ?? null;
    const completedTrialTasks = trialStartedAt
      ? await query<{ count: number }>(
          "SELECT count(*)::int AS count FROM task_completions WHERE user_id=$1 AND completed_at >= $2",
          [user.id, trialStartedAt],
        )
      : null;
    const trialTasksCompleted = number(completedTrialTasks?.rows[0]?.count);
    const trialExpiredByDate =
      profileData?.trial_expires_at != null &&
      new Date(profileData.trial_expires_at).getTime() <= Date.now();
    const trialIsActive = Boolean(
      profileData?.trial_active &&
        trialStartedAt &&
        trialTasksCompleted < TRIAL_TASK_LIMIT &&
        !trialExpiredByDate,
    );
    const trialStatus = !trialStartedAt ? "not_started" : trialIsActive ? "active" : "expired";
    response.json({
      ...(includeSavings
        ? { funds: funds?.rows ?? [], investments: investments?.rows ?? [] }
        : {}),
      vipPackages: plans.rows,
      profile: profileData
        ? { ...profileData, trial_active: trialIsActive, trial_status: trialStatus }
        : null,
      walletBalance: number(wallet.rows[0]?.balance),
    });
  } catch (error) {
    next(error);
  }
});

app.post("/api/app/trial", async (request, response, next) => {
  try {
    const user = (request as express.Request & { authUser: { id: string } }).authUser;
    const result = await query(
      `UPDATE profiles
       SET trial_active=true, trial_started_at=now(), trial_expires_at=NULL
       WHERE id=$1 AND vip_level=0 AND trial_started_at IS NULL
       RETURNING trial_started_at`,
      [user.id],
    );
    if (result.rowCount) {
      response.json({ ok: true, trialExpiresAt: null });
      return;
    }
    const profile = await query<{
      vip_level: number;
      active: boolean;
      trial_expires_at: Date | null;
    }>(
      `SELECT vip_level, trial_expires_at,
       (trial_active AND trial_started_at IS NOT NULL
        AND (trial_expires_at IS NULL OR trial_expires_at > now())
        AND (SELECT count(*) FROM task_completions
             WHERE user_id=profiles.id AND completed_at >= trial_started_at) < $2) AS active
       FROM profiles WHERE id=$1`, [
      user.id,
      TRIAL_TASK_LIMIT,
    ]);
    // A repeated request (e.g. after a lost response) confirms an active trial
    // without starting a new one or changing its original start time.
    if (number(profile.rows[0]?.vip_level) === 0 && profile.rows[0]?.active) {
      response.json({ ok: true, alreadyActive: true, trialExpiresAt: profile.rows[0].trial_expires_at });
      return;
    }
    response.json({
      ok: false,
      reason: number(profile.rows[0]?.vip_level) > 0 ? "HAS_VIP" : "TRIAL_ALREADY_USED",
    });
  } catch (error) {
    next(error);
  }
});

app.get("/api/app/vip-plans", async (request, response, next) => {
  try {
    const user = (request as express.Request & { authUser: { id: string } }).authUser;
    const [plans, profile, wallet] = await Promise.all([
      query(
        `SELECT * FROM vip_packages
         WHERE is_active=true OR level=(SELECT MAX(level) FROM vip_packages)
         ORDER BY level`,
      ),
      query(
        "SELECT vip_level,trial_active,trial_started_at,trial_expires_at FROM profiles WHERE id=$1",
        [user.id],
      ),
      query("SELECT balance FROM wallets WHERE user_id=$1", [user.id]),
    ]);
    response.json({
      plans: plans.rows,
      userVipLevel: number(profile.rows[0]?.vip_level),
      trial: profile.rows[0],
      walletBalance: number(wallet.rows[0]?.balance),
    });
  } catch (error) {
    next(error);
  }
});

app.post("/api/app/vip/purchase", async (request, response, next) => {
  try {
    const user = (request as express.Request & { authUser: { id: string } }).authUser;
    const level = Number(request.body?.level);
    const result = await withTransaction(async (client) => {
      const plan = await client.query<{
        id: string;
        name: string;
        price: string;
        duration_days: number;
      }>("SELECT id,name,price,duration_days FROM vip_packages WHERE level=$1 AND is_active=true", [
        level,
      ]);
      if (!plan.rowCount) return { ok: false, reason: "PACKAGE_NOT_FOUND" };
      const expires = new Date(Date.now() + plan.rows[0].duration_days * 86400000);
      await changeBalance(
        client,
        user.id,
        -number(plan.rows[0].price),
        "vip_purchase",
        `تفعيل ${plan.rows[0].name}`,
        undefined,
        true,
      );
      await client.query(
        "INSERT INTO user_vip (user_id,vip_package_id,expires_at) VALUES ($1,$2,$3)",
        [user.id, plan.rows[0].id, expires],
      );
      await client.query(
        "UPDATE profiles SET vip_level=$1,vip_expires_at=$2, wheel_spins_available = COALESCE(wheel_spins_available, 0) + 1, updated_at = now() WHERE id=$3",
        [level, expires, user.id],
      );
      const wallet = await client.query("SELECT balance FROM wallets WHERE user_id=$1", [user.id]);
      return { ok: true, vipLevel: level, newBalance: number(wallet.rows[0]?.balance) };
    });
    if (result.ok) {
      try {
        const sponsors = await query<{ referrer_id: string }>(
          "SELECT referrer_id FROM referrals WHERE referred_id=$1 ORDER BY level ASC",
          [user.id],
        );
        await settleTeamMilestonesForUsers(sponsors.rows.map((row) => row.referrer_id));
      } catch (settlementError) {
        console.error("Team milestone settlement after VIP purchase failed:", settlementError);
      }
    }
    response.json(result);
  } catch (error) {
    next(error);
  }
});

app.post("/api/app/deposit", async (request, response, next) => {
  try {
    const user = (request as express.Request & { authUser: { id: string } }).authUser;
    const { amount, screenshotUrl, txHash } = request.body ?? {};
    if (typeof screenshotUrl !== "string" || !screenshotUrl.trim()) {
      return response.json({ ok: false, reason: "SCREENSHOT_REQUIRED" });
    }
    const network = String(request.body?.network ?? "").replace(/^USDT-/, "");
    const settings = await getSettings();
    const value = Number(amount);
    if (!Number.isFinite(value) || value < number(settings.min_deposit ?? 10))
      return response.json({ ok: false, reason: "BELOW_MIN_DEPOSIT" });
    const address = settings[`deposit_address_${network}`] ?? "";
    if (!String(address).trim()) {
      return response.json({
        ok: false,
        reason: "DEPOSIT_ADDRESS_UNAVAILABLE",
        message: "عنوان الإيداع غير متوفر لهذه الشبكة حالياً، يرجى التواصل مع الإدارة.",
      });
    }
    const result = await query(
      "INSERT INTO deposits (user_id,amount,network,deposit_address,screenshot_url,tx_hash) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id",
      [user.id, value, network, String(address), screenshotUrl.trim(), txHash ?? null],
    );
    response.json({ ok: true, depositId: result.rows[0].id });
  } catch (error) {
    next(error);
  }
});

app.get("/api/public/about", async (_request, response, next) => {
  try {
    const [settings, links, statistics] = await Promise.all([
      getSettings(true),
      query(
        "SELECT id,label_ar,sublabel_ar,platform,url FROM customer_service_links WHERE is_active=true ORDER BY sort_order",
      ),
      query(`SELECT
        (SELECT count(*) FROM profiles WHERE vip_level BETWEEN 1 AND 7
          AND (vip_expires_at IS NULL OR vip_expires_at > now()))::int AS members_count,
        (SELECT count(*) FROM investment_funds WHERE is_active=true)::int AS funds_count`),
    ]);
    response.json({
      settings: { ...settings, members_count: String(statistics.rows[0].members_count),
        funds_count: String(statistics.rows[0].funds_count) },
      links: links.rows,
    });
  } catch (error) {
    next(error);
  }
});

app.post("/api/app/invest", async (request, response, next) => {
  try {
    const user = (request as express.Request & { authUser: { id: string } }).authUser;
    const { fundId, amount } = request.body ?? {};
    const value = Number(amount);
    const result = await withTransaction(async (client) => {
      if (!Number.isFinite(value) || value <= 0)
        return { ok: false, reason: "BELOW_MIN_INVESTMENT" };
      const investment = await client.query<{
        id: string;
        expected_profit: string;
        created_at: Date;
        matures_at: Date;
      }>(
        `INSERT INTO investments
           (user_id,fund_id,amount,expected_profit,created_at,matures_at)
         SELECT $1,$2,$3::numeric,round($3::numeric * f.profit_percent / 100,4),
                statement_timestamp(),
                statement_timestamp() + (f.duration_days * interval '1 day')
         FROM investment_funds f
         WHERE f.id=$2 AND f.is_active=true AND $3::numeric >= f.min_amount
         RETURNING id, expected_profit::text, created_at, matures_at`,
        [user.id, fundId, value],
      );
      if (!investment.rowCount) return { ok: false, reason: "BELOW_MIN_INVESTMENT" };
      const newBalance = await changeBalance(
        client,
        user.id,
        -value,
        "investment",
        "شراء استثمار",
        investment.rows[0].id,
      );
      await client.query(
        "UPDATE wallets SET invested_balance = invested_balance + $1 WHERE user_id = $2",
        [value, user.id],
      );
      return {
        ok: true,
        investmentId: investment.rows[0].id,
        expectedProfit: number(investment.rows[0].expected_profit),
        createdAt: investment.rows[0].created_at,
        maturesAt: investment.rows[0].matures_at,
        newBalance,
      };
    });
    response.json(result);
  } catch (error) {
    next(error);
  }
});

app.get("/api/app/withdrawal", async (request, response, next) => {
  try {
    response.set("Cache-Control", "no-store");
    const user = (request as express.Request & { authUser: { id: string } }).authUser;
    const [wallet, address, settings, prof] = await Promise.all([
      query("SELECT balance FROM wallets WHERE user_id = $1", [user.id]),
      query("SELECT network,address,locked FROM withdrawal_addresses WHERE user_id = $1", [
        user.id,
      ]),
      getSettings(true),
      query("SELECT can_withdraw FROM profiles WHERE id = $1", [user.id]),
    ]);

    const globalEnabled = settings.withdrawals_enabled !== "false";
    const userEnabled = prof.rows[0]?.can_withdraw !== false;
    const canWithdraw = globalEnabled && userEnabled;
    let disabledReason: string | null = null;
    if (!globalEnabled) {
      disabledReason = "السحب معطل حالياً لجميع المستخدمين بقرار من إدارة المنصة.";
    } else if (!userEnabled) {
      disabledReason = "تم تعطيل ميزة السحب لحسابك. يرجى التواصل مع الدعم الفني.";
    }

    response.json({
      balance: number(wallet.rows[0]?.balance),
      boundAddress: address.rows[0] ?? null,
      canWithdraw,
      disabledReason,
      settings: {
        minWithdrawal: Math.max(6, number(settings.min_withdrawal ?? 6)),
        feePercent: number(settings.withdrawal_fee_percent ?? 10),
        startHour: settings.withdrawal_start_hour ?? "09:00",
        endHour: settings.withdrawal_end_hour ?? "16:00",
      },
    });
  } catch (error) {
    next(error);
  }
});

app.post("/api/app/withdrawal/address", async (request, response, next) => {
  try {
    const user = (request as express.Request & { authUser: { id: string } }).authUser;
    const { network, address } = request.body ?? {};
    const normalizedAddress = typeof address === "string" ? address.trim() : "";
    if (!["ERC20", "BEP20", "TRC20"].includes(network) || normalizedAddress.length < 15) {
      return response.status(400).json({ ok: false, reason: "INVALID_WITHDRAWAL_ADDRESS" });
    }
    const result = await withTransaction(async (client) => {
      const existingOwner = await findOtherWithdrawalAddressOwner(
        client,
        user.id,
        network,
        normalizedAddress,
      );
      if (existingOwner) {
        return {
          ok: false,
          reason: "ADDRESS_ALREADY_USED",
          message: "عنوان السحب مستخدم سابقاً بحساب آخر. يرجى استخدام عنوان مختلف.",
        };
      }
      // Serialize first binds even where a legacy table lacks UNIQUE(user_id).
      await client.query("SELECT id FROM users WHERE id=$1 FOR UPDATE", [user.id]);
      const current = await client.query<{ locked: boolean; network: string; address: string }>(
        "SELECT locked,network,address FROM withdrawal_addresses WHERE user_id=$1 FOR UPDATE",
        [user.id],
      );
      const saved = current.rows[0];
      if (saved?.locked) {
        if (saved.network === network && saved.address === normalizedAddress) {
          return { ok: true, boundAddress: saved, ...saved };
        }
        return { ok: false, reason: "ADDRESS_LOCKED", message: "عنوان السحب مقفل ومحمي بحسابك." };
      }
      if (saved) {
        await client.query(
          "UPDATE withdrawal_addresses SET network=$2,address=$3,locked=true WHERE user_id=$1",
          [user.id, network, normalizedAddress],
        );
      } else {
        await client.query(
          "INSERT INTO withdrawal_addresses(user_id,network,address,locked) VALUES($1,$2,$3,true)",
          [user.id, network, normalizedAddress],
        );
      }
      const boundAddress = { network, address: normalizedAddress, locked: true };
      return { ok: true, boundAddress, ...boundAddress };
    });
    response.json(result);
  } catch (error) {
    next(error);
  }
});

app.post("/api/app/withdrawal", async (request, response, next) => {
  try {
    const user = (request as express.Request & { authUser: { id: string } }).authUser;
    const { network, address, amount } = request.body ?? {};
    const value = Number(amount);
    const settings = await getSettings();

    // Check global withdrawal switch
    if (settings.withdrawals_enabled === "false") {
      return response.status(403).json({
        ok: false,
        reason: "GLOBAL_WITHDRAWALS_DISABLED",
        message: "السحب معطل حالياً لجميع المستخدمين بقرار من إدارة المنصة.",
      });
    }

    // Check per-user withdrawal switch
    const userProf = await query<{ can_withdraw: boolean }>(
      "SELECT can_withdraw FROM profiles WHERE id = $1",
      [user.id],
    );
    if (userProf.rows[0]?.can_withdraw === false) {
      return response.status(403).json({
        ok: false,
        reason: "USER_WITHDRAWALS_DISABLED",
        message: "تم تعطيل ميزة السحب لحسابك. يرجى التواصل مع الدعم الفني.",
      });
    }

    const minimum = Math.max(6, number(settings.min_withdrawal ?? 6));
    if (!Number.isFinite(value) || value <= 0)
      return response.status(400).json({ ok: false, reason: "INVALID_AMOUNT" });
    if (value < minimum)
      return response.json({ ok: false, reason: "BELOW_MIN_WITHDRAWAL", minWithdrawal: minimum });
    const fee = Math.round(value * number(settings.withdrawal_fee_percent ?? 10)) / 100;
    const result = await withTransaction(async (client) => {
      const current = await client.query<{ address: string; network: string; locked: boolean }>(
        "SELECT address,network,locked FROM withdrawal_addresses WHERE user_id=$1",
        [user.id],
      );
      const candidate = current.rows[0];
      if (!candidate?.locked || !candidate.address?.trim()) {
        return { ok: false, reason: "ADDRESS_NOT_BOUND", message: "يرجى ربط عنوان السحب مرة واحدة قبل أول عملية سحب." };
      }
      if (
        (address != null && candidate.address !== String(address).trim()) ||
        (network != null && candidate.network !== network)
      )
        return {
          ok: false,
          reason: "ADDRESS_MISMATCH",
          message: "العنوان لا يطابق العنوان المقفل.",
        };
      const existingOwner = await findOtherWithdrawalAddressOwner(
        client,
        user.id,
        candidate.network,
        candidate.address,
      );
      if (existingOwner) {
        return {
          ok: false,
          reason: "ADDRESS_ALREADY_USED",
          message: "عنوان السحب مستخدم سابقاً بحساب آخر. يرجى التواصل مع الدعم.",
        };
      }
      const locked = await client.query<{ address: string; network: string; locked: boolean }>(
        "SELECT address,network,locked FROM withdrawal_addresses WHERE user_id=$1 FOR SHARE",
        [user.id],
      );
      const saved = locked.rows[0];
      if (
        !saved?.locked ||
        saved.address !== candidate.address ||
        saved.network !== candidate.network
      ) {
        return {
          ok: false,
          reason: "ADDRESS_CHANGED",
          message: "تغير عنوان السحب أثناء الطلب. حدّث الصفحة ثم أعد المحاولة.",
        };
      }
      const withdrawal = await client.query<{ id: string }>(
        "INSERT INTO withdrawals (user_id,amount,fee,net_amount,network,address) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id",
        [user.id, value, fee, value - fee, saved.network, saved.address],
      );
      await changeBalance(client, user.id, -value, "withdrawal", "طلب سحب", withdrawal.rows[0].id);
      return { ok: true, withdrawalId: withdrawal.rows[0].id, netAmount: value - fee, fee };
    });
    response.json(result);
  } catch (error) {
    next(error);
  }
});

app.get("/api/app/tasks", async (request, response, next) => {
  try {
    const user = (request as express.Request & { authUser: { id: string } }).authUser;
    const [settings, walletRes, profile] = await Promise.all([
      getSettings(),
      query("SELECT balance FROM wallets WHERE user_id=$1", [user.id]),
      query<{
        vip_level: number;
        trial_active: boolean;
        trial_started_at: Date | null;
        trial_expires_at: Date | null;
      }>("SELECT vip_level,trial_active,trial_started_at,trial_expires_at FROM profiles WHERE id=$1", [
        user.id,
      ]),
    ]);
    const currentBalance = number(walletRes.rows[0]?.balance);
    const profileRow = profile.rows[0];
    const trialStartedAt = profileRow?.trial_started_at ?? null;
    const mayBeActiveTrial = Boolean(
      number(profileRow?.vip_level) === 0 &&
        profileRow?.trial_active &&
        trialStartedAt &&
        (!profileRow?.trial_expires_at ||
          new Date(profileRow.trial_expires_at).getTime() > Date.now()),
    );
    const completedTrialTasks = mayBeActiveTrial
      ? await query<{ count: number }>(
          "SELECT count(*)::int AS count FROM task_completions WHERE user_id=$1 AND completed_at >= $2",
          [user.id, trialStartedAt],
        )
      : null;
    const trialTasksCompleted = number(completedTrialTasks?.rows[0]?.count);
    const trialActive = isTrialPeriodActive(profileRow, trialTasksCompleted);
    const vipLevel = number(profileRow?.vip_level);

    if (settings.tasks_enabled === "false" && !trialActive) {
      return response.json({
        vipLevel,
        vipName: vipLevel ? `المستوى المميز ${vipLevel}` : "العضوية المميزة",
        isTrial: false,
        videoCommission: 0,
        dailyLimit: 0,
        completedCount: 0,
        remainingTasks: 0,
        videoDuration: 10,
        userBalance: currentBalance,
        allDailyTasksCompleted: true,
        tasksEnabled: false,
        message: "لا توجد مهام اليوم",
        tasks: [],
      });
    }

    const [tasks, completions, plans] = await Promise.all([
      query("SELECT * FROM tasks WHERE is_active=true ORDER BY sort_order"),
      query(
        "SELECT task_id FROM task_completions WHERE user_id=$1 AND completion_date=current_date",
        [user.id],
      ),
      query("SELECT * FROM vip_packages WHERE level=(SELECT vip_level FROM profiles WHERE id=$1)", [
        user.id,
      ]),
    ]);
    const completed = new Set(completions.rows.map((row) => row.task_id));
    const plan = plans.rows[0];
    const trialStatus = !trialStartedAt ? "not_started" : trialActive ? "active" : "expired";
    const reward = vipLevel ? number(plan?.task_reward) : trialActive ? 0.5 : 0;
    const limit = vipLevel ? number(plan?.daily_tasks) : trialActive ? 3 : 0;
    const trialTasksRemaining = trialActive
      ? Math.max(0, TRIAL_TASK_LIMIT - trialTasksCompleted)
      : 0;
    const remainingTasks = trialActive
      ? Math.min(Math.max(0, limit - completed.size), trialTasksRemaining)
      : Math.max(0, limit - completed.size);
    response.json({
      vipLevel,
      vipName: vipLevel
        ? `المستوى المميز ${vipLevel}`
        : trialActive
          ? "الفترة التجريبية"
          : "العضوية المميزة",
      isTrial: trialActive,
      trialStatus,
      trialExpiresAt: profile.rows[0]?.trial_expires_at,
      videoCommission: reward,
      dailyLimit: limit,
      completedCount: completed.size,
      remainingTasks,
      videoDuration: 10,
      userBalance: currentBalance,
      allDailyTasksCompleted: remainingTasks <= 0,
      tasksEnabled: true,
      tasks: tasks.rows.map((task) => ({
        id: task.id,
        taskNumber: task.task_number,
        title: task.title,
        description: task.description,
        youtubeId: task.youtube_id,
        videoUrl: `https://www.youtube.com/embed/${task.youtube_id}?enablejsapi=1&playsinline=1&rel=0&modestbranding=1`,
        thumbnailUrl: `https://img.youtube.com/vi/${task.youtube_id}/hqdefault.jpg`,
        durationSeconds: task.duration_seconds,
        vipRequirement: vipLevel ? `المستوى المميز ${vipLevel}` : "الفترة التجريبية",
        reward,
        isCompletedToday: completed.has(task.id),
        status: completed.has(task.id)
          ? "REWARDED"
          : remainingTasks <= 0
            ? "LOCKED"
            : "AVAILABLE",
      })),
    });
  } catch (error) {
    next(error);
  }
});

app.post("/api/app/tasks/complete", async (request, response, next) => {
  try {
    const user = (request as express.Request & { authUser: { id: string } }).authUser;
    const { taskId, watchedSeconds } = request.body ?? {};
    const result = await withTransaction(async (client) => {
      const profile = await client.query<{
        vip_level: number;
        trial_active: boolean;
        trial_started_at: Date | null;
        trial_expires_at: Date | null;
      }>(
        "SELECT vip_level,trial_active,trial_started_at,trial_expires_at FROM profiles WHERE id=$1 FOR UPDATE",
        [user.id],
      );
      const profileRow = profile.rows[0];
      if (!profileRow) return { ok: false, reason: "TRIAL_NOT_ACTIVE" };
      const vipLevel = number(profileRow.vip_level);
      const mayBeActiveTrial = Boolean(
        vipLevel === 0 &&
          profileRow.trial_active &&
          profileRow.trial_started_at &&
          (!profileRow.trial_expires_at ||
            new Date(profileRow.trial_expires_at).getTime() > Date.now()),
      );
      const trialCount = mayBeActiveTrial
        ? await client.query<{ count: number }>(
            "SELECT count(*)::int AS count FROM task_completions WHERE user_id=$1 AND completed_at >= $2",
            [user.id, profileRow.trial_started_at],
          )
        : null;
      const trialTasksCompleted = number(trialCount?.rows[0]?.count);
      const trialActive = isTrialPeriodActive(profileRow, trialTasksCompleted);
      const taskSetting = await client.query<{ value: string }>(
        "SELECT value FROM platform_settings WHERE key='tasks_enabled' FOR SHARE",
      );
      const tasksGloballyEnabled = taskSetting.rows[0]?.value !== "false";
      if (!tasksGloballyEnabled && !trialActive) {
        return { ok: false, reason: "TASKS_DISABLED" };
      }

      const task = await client.query("SELECT id FROM tasks WHERE id=$1 AND is_active=true", [
        taskId,
      ]);
      if (!task.rowCount) return { ok: false, reason: "TASK_NOT_FOUND" };

      if (vipLevel === 0 && !trialActive) {
        if (profileRow.trial_active) {
          await client.query("UPDATE profiles SET trial_active=false WHERE id=$1", [user.id]);
        }
        return {
          ok: false,
          reason: profileRow.trial_started_at ? "TRIAL_EXPIRED" : "TRIAL_NOT_ACTIVE",
        };
      }
      const plan = await client.query<{ task_reward: string; daily_tasks: number }>(
        "SELECT task_reward,daily_tasks FROM vip_packages WHERE level=$1",
        [vipLevel],
      );
      const reward = number(plan.rows[0]?.task_reward) || (trialActive ? 0.5 : 0);
      const limit = number(plan.rows[0]?.daily_tasks) || (trialActive ? 3 : 0);
      const count = await client.query(
        "SELECT count(*)::int AS count FROM task_completions WHERE user_id=$1 AND completion_date=current_date",
        [user.id],
      );
      // Profile lock serializes claims even on legacy tables lacking UNIQUE.
      const priorCompletion = await client.query(
        "SELECT id FROM task_completions WHERE user_id=$1 AND task_id=$2 AND completion_date=current_date",
        [user.id, taskId],
      );
      if (priorCompletion.rowCount) return { ok: false, reason: "ALREADY_COMPLETED_TODAY" };
      if (number(count.rows[0]?.count) >= limit)
        return { ok: false, reason: "DAILY_LIMIT_REACHED" };
      const inserted = await client.query<{ id: string }>(
        "INSERT INTO task_completions (user_id,task_id,completion_date,started_at,completed_at,reward,watched_seconds) VALUES ($1,$2,current_date,now(),now(),$3,$4) ON CONFLICT DO NOTHING RETURNING id",
        [user.id, taskId, reward, Number(watchedSeconds) || 0],
      );
      if (!inserted.rowCount) return { ok: false, reason: "ALREADY_COMPLETED_TODAY" };
      if (trialActive && trialTasksCompleted + 1 >= TRIAL_TASK_LIMIT) {
        await client.query("UPDATE profiles SET trial_active=false WHERE id=$1", [user.id]);
      }
      await changeBalance(
        client,
        user.id,
        reward,
        "task_reward",
        "مكافأة المهمة",
        inserted.rows[0].id,
      );
      await client.query(
        "INSERT INTO rewards (user_id,source,amount,description_ar,reference_id) VALUES ($1,'task',$2,'مكافأة مشاهدة المهمة',$3)",
        [user.id, reward, inserted.rows[0].id],
      );
      return { ok: true, reward };
    });
    response.json(result);
  } catch (error) {
    next(error);
  }
});

app.get("/api/app/rewards", async (request, response, next) => {
  try {
    const user = (request as express.Request & { authUser: { id: string } }).authUser;
    const [result, wallet, daily, settings] = await Promise.all([
      query(
        "SELECT id,source,amount,description_ar,created_at FROM rewards WHERE user_id=$1 ORDER BY created_at DESC LIMIT 50",
        [user.id],
      ),
      query("SELECT balance,total_earned FROM wallets WHERE user_id=$1", [user.id]),
      query("SELECT id FROM daily_login_rewards WHERE user_id=$1 AND reward_date=current_date", [
        user.id,
      ]),
      getSettings(),
    ]);
    response.json({
      rewards: result.rows.map((row) => ({
        id: row.id,
        source: row.source,
        amount: number(row.amount),
        description: row.description_ar,
        createdAt: row.created_at,
      })),
      balance: number(wallet.rows[0]?.balance),
      totalEarned: number(wallet.rows[0]?.total_earned),
      dailyRewardClaimed: Boolean(daily.rowCount),
      dailyRewardAmount: number(settings.daily_login_reward ?? 0),
    });
  } catch (error) {
    next(error);
  }
});

app.post("/api/app/team/settle-milestones", async (request, response, next) => {
  try {
    const user = (request as express.Request & { authUser: { id: string } }).authUser;
    const settlement = await settleTeamMilestonesForUsers([user.id]);
    const claims = await query<{
      threshold: number;
      reward_kind: "cash" | "vip";
      reward_amount: string;
      vip_level: number | null;
      created_at: Date;
    }>(
      `SELECT c.threshold,c.reward_kind,c.reward_amount,v.level AS vip_level,c.created_at
       FROM team_milestone_claims c
       LEFT JOIN vip_packages v ON v.id=c.vip_package_id
       WHERE c.user_id=$1 ORDER BY c.threshold`,
      [user.id],
    );
    response.json({
      ok: true,
      ...settlement,
      milestones: claims.rows.map((row) => ({
        members: Number(row.threshold),
        kind: row.reward_kind,
        amount: number(row.reward_amount),
        vipLevel: row.vip_level === null ? null : Number(row.vip_level),
        claimedAt: row.created_at,
      })),
    });
  } catch (error) {
    next(error);
  }
});

app.get("/api/app/team", async (request, response, next) => {
  try {
    const user = (request as express.Request & { authUser: { id: string } }).authUser;
    const [
      profile,
      referrals,
      wallet,
      settings,
      commissions,
      commissionTotals,
      milestones,
      maxVip,
    ] = await Promise.all([
      query("SELECT id,username,email,referral_code,vip_level FROM profiles WHERE id=$1", [user.id]),
      query(
        `WITH RECURSIVE profile_team AS (
           SELECT id, 1 AS level, ARRAY[$1::uuid, id] AS visited
           FROM profiles WHERE referred_by=$1 AND id<>$1
           UNION ALL
           SELECT p.id, t.level+1, t.visited || p.id
           FROM profiles p JOIN profile_team t ON p.referred_by=t.id
           WHERE t.level<3 AND NOT p.id=ANY(t.visited)
         ), members AS (
           SELECT referred_id AS id, level FROM referrals
           WHERE referrer_id=$1 AND level BETWEEN 1 AND 3 AND referred_id<>$1
           UNION ALL SELECT id, level FROM profile_team
         )
         SELECT p.id,p.username,p.email,p.vip_level,p.vip_expires_at,p.created_at,min(m.level)::int AS level
         FROM members m JOIN profiles p ON p.id=m.id
         GROUP BY p.id ORDER BY p.created_at DESC`,
        [user.id],
      ),
      query("SELECT team_income FROM wallets WHERE user_id=$1", [user.id]),
      getSettings(),
      query(
        `SELECT rc.id, rc.level, rc.amount, rc.created_at, p.username AS referred_username
         FROM referral_commissions rc
         JOIN profiles p ON p.id = rc.referred_id
         WHERE rc.referrer_id = $1
         ORDER BY rc.created_at DESC LIMIT 50`,
        [user.id],
      ),
      query<{ level: number; total: string }>(
        `SELECT level, COALESCE(SUM(amount),0)::text AS total
         FROM referral_commissions
         WHERE referrer_id=$1
         GROUP BY level`,
        [user.id],
      ),
      query<{
        threshold: number;
        reward_kind: "cash" | "vip";
        reward_amount: string;
        vip_level: number | null;
        created_at: Date;
      }>(
        `SELECT c.threshold,c.reward_kind,c.reward_amount,v.level AS vip_level,c.created_at
         FROM team_milestone_claims c
         LEFT JOIN vip_packages v ON v.id=c.vip_package_id
         WHERE c.user_id=$1 ORDER BY c.threshold`,
        [user.id],
      ),
      query<{ level: number | null }>(
        "SELECT max(level)::int AS level FROM vip_packages WHERE is_active=true",
      ),
    ]);

    const l1Members = referrals.rows.filter((r) => Number(r.level) === 1);
    const l2Members = referrals.rows.filter((r) => Number(r.level) === 2);
    const l3Members = referrals.rows.filter((r) => Number(r.level) === 3);
    const earningsForLevel = (level: number) =>
      number(commissionTotals.rows.find((row) => Number(row.level) === level)?.total);
    const l1Earnings = earningsForLevel(1);
    const l2Earnings = earningsForLevel(2);
    const l3Earnings = earningsForLevel(3);

    const r1 = referralRate(settings.referral_rate_l1, 0.08);
    const r2 = referralRate(settings.referral_rate_l2, 0.04);
    const r3 = referralRate(settings.referral_rate_l3, 0.01);

    response.json({
      referralCode: profile.rows[0]?.referral_code || "",
      userVipLevel: number(profile.rows[0]?.vip_level),
      maxVipLevel: maxVip.rows[0]?.level === null ? null : number(maxVip.rows[0]?.level),
      totalMembers: referrals.rows.length,
      teamRewards: number(wallet.rows[0]?.team_income),
      teamIncome: number(wallet.rows[0]?.team_income),
      rates: { l1: r1, l2: r2, l3: r3 },
      levels: [
        {
          level: 1,
          members: l1Members.length,
          earnings: l1Earnings,
          ratePercent: `${Number((r1 * 100).toFixed(4))}%`,
        },
        {
          level: 2,
          members: l2Members.length,
          earnings: l2Earnings,
          ratePercent: `${Number((r2 * 100).toFixed(4))}%`,
        },
        {
          level: 3,
          members: l3Members.length,
          earnings: l3Earnings,
          ratePercent: `${Number((r3 * 100).toFixed(4))}%`,
        },
      ],
      members: referrals.rows.map((row) => ({
        id: row.id,
        username: row.username,
        email: row.email,
        level: Number(row.level),
        vipLevel: number(row.vip_level),
        vipExpiresAt: row.vip_expires_at,
        createdAt: row.created_at,
      })),
      commissions: commissions.rows,
      milestones: milestones.rows.map((row) => ({
        members: Number(row.threshold),
        kind: row.reward_kind,
        amount: number(row.reward_amount),
        vipLevel: row.vip_level === null ? null : Number(row.vip_level),
        claimedAt: row.created_at,
      })),
    });
  } catch (error) {
    next(error);
  }
});

app.get("/api/app/notifications", async (request, response, next) => {
  try {
    const user = (request as express.Request & { authUser: { id: string } }).authUser;
    const result = await query(
      `SELECT id,title_ar,body_ar,link,is_read,created_at,
              COUNT(*) FILTER (WHERE is_read=false) OVER () AS unread_count
       FROM notifications
       WHERE user_id=$1
       ORDER BY created_at DESC
       LIMIT 30`,
      [user.id],
    );
    response.json({
      notifications: result.rows.map((row) => ({
        id: row.id,
        userId: user.id,
        title: row.title_ar,
        body: row.body_ar,
        relatedPage: row.link,
        isRead: row.is_read,
        createdAt: row.created_at,
      })),
      unreadCount: Number(result.rows[0]?.unread_count ?? 0),
    });
  } catch (error) {
    next(error);
  }
});

app.post("/api/app/notifications/read", async (request, response, next) => {
  try {
    const user = (request as express.Request & { authUser: { id: string } }).authUser;
    const { markAll, notificationId } = request.body ?? {};
    let result;

    if (markAll === true) {
      result = await query(
        "UPDATE notifications SET is_read=true WHERE user_id=$1 AND is_read=false",
        [user.id],
      );
    } else {
      if (typeof notificationId !== "string" || !notificationId.trim()) {
        response.status(400).json({ error: "notificationId or markAll is required" });
        return;
      }
      result = await query(
        "UPDATE notifications SET is_read=true WHERE user_id=$1 AND id=$2 AND is_read=false",
        [
          user.id,
          notificationId,
        ],
      );
    }

    response.json({ ok: true, markedCount: result.rowCount ?? result.rows.length });
  } catch (error) {
    next(error);
  }
});

app.use("/api/admin", async (request, response, next) => {
  try {
    const user = await requireAdmin(request, response);
    (request as express.Request & { authUser: typeof user }).authUser = user;
    next();
  } catch (error) {
    next(error);
  }
});

app.get("/api/admin/overview", async (request, response, next) => {
  try {
    await requireAdmin(request);
    const [
      users,
      pendingDeposits,
      pendingWithdrawals,
      approvedWithdrawals,
      approvedDeposits,
      walletsBalance,
      investments,
      tasks,
    ] = await Promise.all([
      query("SELECT count(*)::int AS count FROM users"),
      query(
        "SELECT count(*)::int AS count, coalesce(sum(amount),0) AS amount FROM deposits WHERE status='pending'",
      ),
      query(
        "SELECT count(*)::int AS count, coalesce(sum(amount),0) AS amount FROM withdrawals WHERE status='pending'",
      ),
      query(
        `SELECT count(*)::int AS count,
                coalesce(sum(amount), 0) AS amount
         FROM withdrawals
         WHERE status IN ('approved', 'completed')`,
      ),
      query(
        "SELECT count(*)::int AS count, coalesce(sum(amount),0) AS amount FROM deposits WHERE status IN ('approved', 'completed')",
      ),
      query("SELECT coalesce(sum(balance),0) AS total_balance FROM wallets"),
      query(
        "SELECT count(*)::int AS count, coalesce(sum(amount),0) AS amount FROM investments WHERE status='active'",
      ),
      query("SELECT count(*)::int AS count FROM task_completions"),
    ]);

    const totalWithdrawnAmount = number(approvedWithdrawals.rows[0]?.amount);
    const totalDepositedAmount = number(approvedDeposits.rows[0]?.amount);
    const totalBalanceAmount = number(walletsBalance.rows[0]?.total_balance);
    const usersCountNum = number(users.rows[0]?.count);

    response.json({
      usersCount: usersCountNum,
      totalUsers: usersCountNum,
      totalBalance: totalBalanceAmount,
      totalDeposited: totalDepositedAmount,
      totalWithdrawn: totalWithdrawnAmount,
      pendingDepositsCount: number(pendingDeposits.rows[0]?.count),
      pendingDepositsAmount: number(pendingDeposits.rows[0]?.amount),
      pendingWithdrawalsCount: number(pendingWithdrawals.rows[0]?.count),
      pendingWithdrawalsAmount: number(pendingWithdrawals.rows[0]?.amount),
      approvedWithdrawalsCount: number(approvedWithdrawals.rows[0]?.count),
      approvedWithdrawalsAmount: totalWithdrawnAmount,
      activeInvestmentsCount: number(investments.rows[0]?.count),
      activeInvestmentsVolume: number(investments.rows[0]?.amount),
      taskCompletionsCount: number(tasks.rows[0]?.count),
      totalTasksCompleted: number(tasks.rows[0]?.count),
    });
  } catch (error) {
    next(error);
  }
});

app.get("/api/admin/users", async (_request, response, next) => {
  try {
    const result = await query(
      `WITH team_members AS (
         SELECT r.referrer_id, r.referred_id AS member_id
         FROM referrals r
         WHERE r.level BETWEEN 1 AND 3
         UNION
         SELECT p_member.referred_by AS referrer_id, p_member.id AS member_id
         FROM profiles p_member
         WHERE p_member.referred_by IS NOT NULL
       ),
       approved_withdrawals_by_user AS (
         SELECT user_id, sum(amount) AS withdrawn_amount
         FROM withdrawals
         WHERE status IN ('approved', 'completed')
         GROUP BY user_id
       ),
       team_metrics AS (
         SELECT tm.referrer_id,
                count(DISTINCT tm.member_id) FILTER (
                  WHERE member.vip_level BETWEEN 1 AND 7
                    AND (member.vip_expires_at IS NULL OR member.vip_expires_at > now())
                )::int AS team_vip_count,
                coalesce(sum(awu.withdrawn_amount), 0) AS team_withdrawn
         FROM team_members tm
         JOIN profiles member ON member.id = tm.member_id
         LEFT JOIN approved_withdrawals_by_user awu ON awu.user_id = tm.member_id
         GROUP BY tm.referrer_id
       ),
       user_withdrawals AS (
         SELECT user_id, withdrawn_amount AS user_approved_withdrawn
         FROM approved_withdrawals_by_user
       )
       SELECT p.id, p.username, p.email, p.phone, p.referral_code, p.vip_level, p.trial_active,
              p.is_blocked, p.can_withdraw, p.wheel_spins_available, p.created_at,
              w.balance, w.total_deposited, w.total_withdrawn, w.invested_balance, w.team_income,
              wa.address AS withdrawal_address, wa.network AS withdrawal_network,
               coalesce(tm.team_vip_count, 0) AS team_vip_count,
               coalesce(tm.team_withdrawn, 0) AS team_withdrawn,
               coalesce(uw.user_approved_withdrawn, 0) AS user_approved_withdrawn
       FROM profiles p
       LEFT JOIN wallets w ON w.user_id = p.id
       LEFT JOIN withdrawal_addresses wa ON wa.user_id = p.id
        LEFT JOIN team_metrics tm ON tm.referrer_id = p.id
        LEFT JOIN user_withdrawals uw ON uw.user_id = p.id
       ORDER BY p.created_at DESC`,
    );
    response.json(
      result.rows.map((row) => ({
        id: row.id,
        username: row.username,
        email: row.email,
        phone: row.phone,
        referralCode: row.referral_code,
        vipLevel: row.vip_level,
        trialActive: row.trial_active,
        isBlocked: row.is_blocked,
        canWithdraw: row.can_withdraw !== false,
        wheelSpins: number(row.wheel_spins_available ?? 0),
        withdrawalAddress: row.withdrawal_address || null,
        withdrawalNetwork: row.withdrawal_network || null,
        createdAt: row.created_at,
        balance: number(row.balance),
        totalDeposited: number(row.total_deposited),
        totalWithdrawn: number(row.user_approved_withdrawn),
        userWithdrawn: number(row.user_approved_withdrawn),
        teamWithdrawn: number(row.team_withdrawn),
        teamVipCount: number(row.team_vip_count),
        teamCount: number(row.team_vip_count),
        investedBalance: number(row.invested_balance),
        teamIncome: number(row.team_income),
      })),
    );
  } catch (error) {
    next(error);
  }
});

app.post("/api/admin/users/block", async (request, response, next) => {
  try {
    const admin = (request as express.Request & { authUser: { id: string } }).authUser;
    const isBlocked = Boolean(request.body?.isBlocked ?? request.body?.blocked);
    await query("UPDATE profiles SET is_blocked=$1, updated_at=now() WHERE id=$2", [
      isBlocked,
      request.body?.userId,
    ]);
    await query(
      "INSERT INTO admin_actions (admin_id,action,target_user_id,details) VALUES ($1,$2,$3,$4)",
      [
        admin.id,
        isBlocked ? "BLOCK_USER" : "UNBLOCK_USER",
        request.body?.userId,
        JSON.stringify({ isBlocked }),
      ],
    );
    response.json({ ok: true });
  } catch (error) {
    next(error);
  }
});

app.post("/api/admin/users/password", async (request, response, next) => {
  try {
    const admin = (request as express.Request & { authUser: { id: string } }).authUser;
    const userId = request.body?.userId;
    const newPassword = request.body?.newPassword;

    if (
      typeof userId !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        userId,
      )
    ) {
      return response.status(400).json({ message: "معرّف المستخدم غير صالح." });
    }
    if (
      typeof newPassword !== "string" ||
      newPassword.length < 8 ||
      Buffer.byteLength(newPassword, "utf8") > 72
    ) {
      return response
        .status(400)
        .json({ message: "كلمة المرور يجب أن تكون 8 أحرف على الأقل وألا تتجاوز 72 بايتًا." });
    }

    const passwordHash = await hashPassword(newPassword);
    const sessionToken =
      request.cookies?.valoriza_session ||
      request.header("authorization")?.replace(/^Bearer /, "");
    if (!sessionToken) return response.status(401).json({ message: "UNAUTHORIZED" });
    const currentSessionHash = crypto.createHash("sha256").update(sessionToken).digest("hex");

    const updated = await withTransaction(async (client) => {
      const target = await client.query<{ id: string }>(
        "SELECT id FROM users WHERE id = $1 FOR UPDATE",
        [userId],
      );
      if (!target.rowCount) return false;

      await client.query("UPDATE users SET password_hash = $1 WHERE id = $2", [
        passwordHash,
        userId,
      ]);
      // End every other session for this user while preserving the admin's
      // current session if they are changing their own password.
      await client.query(
        "DELETE FROM sessions WHERE user_id = $1 AND token_hash <> $2",
        [userId, currentSessionHash],
      );
      await client.query(
        "INSERT INTO admin_actions (admin_id, action, target_user_id, details) VALUES ($1, $2, $3, $4)",
        [
          admin.id,
          "RESET_USER_PASSWORD",
          userId,
          JSON.stringify({ sessionsRevoked: true }),
        ],
      );
      return true;
    });

    if (!updated) return response.status(404).json({ message: "المستخدم غير موجود." });
    return response.json({ ok: true });
  } catch (error) {
    return next(error);
  }
});

app.post("/api/admin/users/toggle-withdrawal", async (request, response, next) => {
  try {
    const admin = (request as express.Request & { authUser: { id: string } }).authUser;
    const { userId, canWithdraw } = request.body ?? {};
    await query("UPDATE profiles SET can_withdraw = $1, updated_at = now() WHERE id = $2", [
      Boolean(canWithdraw),
      userId,
    ]);
    await query(
      "INSERT INTO admin_actions (admin_id, action, target_user_id, details) VALUES ($1, $2, $3, $4)",
      [
        admin.id,
        "TOGGLE_USER_WITHDRAWAL",
        userId,
        JSON.stringify({ canWithdraw: Boolean(canWithdraw) }),
      ],
    );
    response.json({ ok: true, canWithdraw: Boolean(canWithdraw) });
  } catch (error) {
    next(error);
  }
});

app.post("/api/admin/users/withdrawal-address", async (request, response, next) => {
  try {
    const admin = (request as express.Request & { authUser: { id: string } }).authUser;
    const { userId, address, network } = request.body ?? {};
    const targetUserId = typeof userId === "string" ? userId.trim() : "";
    const net = typeof network === "string" && network ? network : "TRC20";
    const addr = String(address ?? "").trim();
    if (
      !targetUserId ||
      !["ERC20", "BEP20", "TRC20"].includes(net) ||
      addr.length < 15
    ) {
      return response.status(400).json({
        ok: false,
        reason: "INVALID_WITHDRAWAL_ADDRESS",
        message: "عنوان المحفظة أو الشبكة غير صالح.",
      });
    }
    const result = await withTransaction(async (client) => {
      const existingOwner = await findOtherWithdrawalAddressOwner(
        client,
        targetUserId,
        net,
        addr,
      );
      if (existingOwner) {
        return {
          ok: false,
          reason: "ADDRESS_ALREADY_USED",
          message: "عنوان السحب مستخدم سابقاً بحساب آخر. اختر عنواناً مختلفاً.",
        };
      }
      const target = await client.query("SELECT id FROM users WHERE id=$1 FOR UPDATE", [
        targetUserId,
      ]);
      if (!target.rowCount) {
        return { ok: false, reason: "USER_NOT_FOUND", message: "المستخدم غير موجود." };
      }
      await client.query(
        `INSERT INTO withdrawal_addresses (user_id, network, address, locked)
         VALUES ($1, $2, $3, false)
         ON CONFLICT (user_id) DO UPDATE SET address = $3, network = $2, locked = false`,
        [targetUserId, net, addr],
      );
      await client.query(
        "INSERT INTO admin_actions (admin_id, action, target_user_id, details) VALUES ($1, $2, $3, $4)",
        [
          admin.id,
          "UPDATE_USER_WITHDRAWAL_ADDRESS",
          targetUserId,
          JSON.stringify({ address: addr, network: net }),
        ],
      );
      return { ok: true, address: addr, network: net };
    });
    if (!result.ok) {
      return response.status(result.reason === "ADDRESS_ALREADY_USED" ? 409 : 404).json(result);
    }
    response.json(result);
  } catch (error) {
    next(error);
  }
});

app.post("/api/admin/users/add-wheel-spin", async (request, response, next) => {
  try {
    const admin = (request as express.Request & { authUser: { id: string } }).authUser;
    const { userId, count } = request.body ?? {};
    const addCount = Math.max(1, Number(count) || 1);
    const updated = await query<{ wheel_spins_available: number }>(
      `UPDATE profiles
       SET wheel_spins_available = COALESCE(wheel_spins_available, 0) + $1, updated_at = now()
       WHERE id = $2 RETURNING wheel_spins_available`,
      [addCount, userId],
    );
    await query("INSERT INTO notifications (user_id, title_ar, body_ar) VALUES ($1, $2, $3)", [
      userId,
      "فرصة مجانية لعجلة الحظ! 🎟️",
      `منحتك إدارة المنصة ${addCount} فرصة مجانية إضافية في عجلة الحظ. جرب حظك الآن!`,
    ]);
    await query(
      "INSERT INTO admin_actions (admin_id, action, target_user_id, details) VALUES ($1, $2, $3, $4)",
      [admin.id, "ADD_FREE_WHEEL_SPIN", userId, JSON.stringify({ count: addCount })],
    );
    response.json({ ok: true, newSpins: updated.rows[0]?.wheel_spins_available ?? addCount });
  } catch (error) {
    next(error);
  }
});

app.post("/api/admin/users/vip", async (request, response, next) => {
  try {
    const admin = (request as express.Request & { authUser: { id: string } }).authUser;
    const targetUserId = request.body?.targetUserId;
    const vipLevel = Number(request.body?.vipLevel);
    await query(
      "UPDATE profiles SET vip_level=$1, vip_expires_at=NULL, wheel_spins_available = COALESCE(wheel_spins_available, 0) + 1, updated_at=now() WHERE id=$2",
      [vipLevel, targetUserId],
    );
    await query(
      "INSERT INTO notifications (user_id,title_ar,body_ar) VALUES ($1,'ترقية مستوى العضوية المميزة',$2)",
      [
        targetUserId,
        `تم تحديث رتبتك إلى المستوى المميز ${vipLevel} من قبل إدارة المنصة وحصلت على فرصة واحدة في عجلة الحظ.`,
      ],
    );
    await query(
      "INSERT INTO admin_actions (admin_id,action,target_user_id,details) VALUES ($1,'SET_VIP_LEVEL',$2,$3)",
      [admin.id, targetUserId, JSON.stringify({ vipLevel })],
    );
    response.json({ ok: true });
  } catch (error) {
    next(error);
  }
});

app.post("/api/admin/users/balance", async (request, response, next) => {
  try {
    const admin = (request as express.Request & { authUser: { id: string } }).authUser;
    const targetUserId = request.body?.targetUserId;
    const amount = Number(request.body?.amount);
    const reason = String(request.body?.reason ?? "تعديل إداري");
    const result = await withTransaction(async (client) => {
      const balance = await changeBalance(client, targetUserId, amount, "admin_adjustment", reason);
      await client.query(
        "INSERT INTO admin_actions (admin_id,action,target_user_id,details) VALUES ($1,'ADJUST_BALANCE',$2,$3)",
        [admin.id, targetUserId, JSON.stringify({ amount, reason })],
      );
      return { ok: true, balance };
    });
    response.json(result);
  } catch (error) {
    next(error);
  }
});

app.get("/api/admin/deposits", async (_request, response, next) => {
  try {
    const result = await query(
      `SELECT d.id,d.user_id,d.amount,d.network,d.deposit_address,
              (d.screenshot_url IS NOT NULL AND d.screenshot_url <> '') AS has_proof,
              d.tx_hash,d.status,d.reject_reason,d.reviewed_at,d.created_at,
              COALESCE(p.username,u.email) AS username,
              COALESCE(p.email,u.email) AS email
       FROM deposits d
       LEFT JOIN profiles p ON p.id=d.user_id
       LEFT JOIN users u ON u.id=d.user_id
       ORDER BY (d.status='pending') DESC,d.created_at DESC`,
    );
    response.json(
      result.rows.map((row) => ({
        id: row.id,
        userId: row.user_id,
        username: row.username,
        email: row.email,
        amount: number(row.amount),
        network: row.network,
        depositAddress: row.deposit_address,
        hasProof: row.has_proof,
        txHash: row.tx_hash,
        status: row.status,
        rejectReason: row.reject_reason,
        reviewedAt: row.reviewed_at,
        createdAt: row.created_at,
      })),
    );
  } catch (error) {
    next(error);
  }
});

app.get("/api/admin/deposits/:depositId/screenshot", async (request, response, next) => {
  try {
    const depositId = request.params.depositId;
    if (!/^[0-9a-f-]{36}$/i.test(depositId)) {
      return response.status(400).json({ message: "INVALID_DEPOSIT_ID" });
    }
    const result = await query<{ screenshot_url: string | null }>(
      "SELECT screenshot_url FROM deposits WHERE id=$1",
      [depositId],
    );
    if (!result.rowCount) return response.status(404).json({ message: "DEPOSIT_NOT_FOUND" });
    const screenshotUrl = result.rows[0].screenshot_url;
    if (!screenshotUrl) return response.status(404).json({ message: "DEPOSIT_PROOF_NOT_FOUND" });
    response.json({ screenshotUrl });
  } catch (error) {
    next(error);
  }
});

app.post("/api/admin/deposits/review", async (request, response, next) => {
  try {
    const admin = (request as express.Request & { authUser: { id: string } }).authUser;
    const { depositId, action, rejectReason } = request.body ?? {};
    if (!depositId || !["approve", "reject"].includes(action)) {
      return response.status(400).json({ message: "INVALID_ADMIN_INPUT" });
    }
    const result = await withTransaction(async (client) => {
      const deposit = await client.query<{
        id: string;
        user_id: string;
        amount: string;
        status: string;
      }>("SELECT id,user_id,amount,status FROM deposits WHERE id=$1 FOR UPDATE", [depositId]);
      if (!deposit.rowCount) throw Object.assign(new Error("DEPOSIT_NOT_FOUND"), { status: 404 });
      if (deposit.rows[0].status !== "pending")
        throw Object.assign(new Error("ALREADY_PROCESSED"), { status: 409 });
      const status = action === "approve" ? "approved" : "rejected";
      if (status === "approved") {
        const depAmount = number(deposit.rows[0].amount);
        const depositTransaction = await changeBalance(
          client,
          deposit.rows[0].user_id,
          depAmount,
          "deposit",
          "اعتماد طلب الإيداع",
          depositId,
          true,
        );
        await distributeReferralCommissions(
          client,
          deposit.rows[0].user_id,
          depAmount,
          depositTransaction.transactionId,
          "عمولة إيداع إحالة",
        );
      }
      await client.query(
        "UPDATE deposits SET status=$1,reject_reason=$2,reviewed_at=now(),reviewed_by=$3 WHERE id=$4",
        [status, rejectReason ?? null, admin.id, depositId],
      );
      await client.query(
        "INSERT INTO admin_actions (admin_id,action,target_user_id,details) VALUES ($1,$2,$3,$4)",
        [
          admin.id,
          status === "approved" ? "APPROVE_DEPOSIT" : "REJECT_DEPOSIT",
          deposit.rows[0].user_id,
          JSON.stringify({ depositId, rejectReason }),
        ],
      );
      return { ok: true };
    });
    response.json(result);
  } catch (error) {
    next(error);
  }
});

app.get("/api/admin/withdrawals", async (_request, response, next) => {
  try {
    const result = await query(
      `SELECT w.*,p.username,p.email FROM withdrawals w JOIN profiles p ON p.id=w.user_id
       ORDER BY w.created_at DESC`,
    );
    response.json(
      result.rows.map((row) => ({
        id: row.id,
        userId: row.user_id,
        username: row.username,
        email: row.email,
        network: row.network,
        address: row.address,
        amount: number(row.amount),
        fee: number(row.fee),
        netAmount: number(row.net_amount),
        status: row.status,
        reviewedAt: row.reviewed_at,
        createdAt: row.created_at,
      })),
    );
  } catch (error) {
    next(error);
  }
});

app.post("/api/admin/withdrawals/review", async (request, response, next) => {
  try {
    const admin = (request as express.Request & { authUser: { id: string } }).authUser;
    const { withdrawalId, action, rejectReason } = request.body ?? {};
    const result = await withTransaction(async (client) => {
      const withdrawal = await client.query<{
        id: string;
        user_id: string;
        amount: string;
        status: string;
      }>("SELECT id,user_id,amount,status FROM withdrawals WHERE id=$1 FOR UPDATE", [withdrawalId]);
      if (!withdrawal.rowCount)
        throw Object.assign(new Error("WITHDRAWAL_NOT_FOUND"), { status: 404 });
      if (withdrawal.rows[0].status !== "pending")
        throw Object.assign(new Error("ALREADY_PROCESSED"), { status: 409 });
      if (action === "reject") {
        await changeBalance(
          client,
          withdrawal.rows[0].user_id,
          number(withdrawal.rows[0].amount),
          "withdrawal_refund",
          "استرجاع طلب سحب مرفوض",
          withdrawalId,
        );
      }
      await client.query(
        "UPDATE withdrawals SET status=$1,reject_reason=$2,reviewed_at=now(),reviewed_by=$3 WHERE id=$4",
        [
          action === "approve" ? "approved" : "rejected",
          rejectReason ?? null,
          admin.id,
          withdrawalId,
        ],
      );
      await client.query(
        "INSERT INTO admin_actions (admin_id,action,target_user_id,details) VALUES ($1,$2,$3,$4)",
        [
          admin.id,
          action === "approve" ? "APPROVE_WITHDRAWAL" : "REJECT_WITHDRAWAL",
          withdrawal.rows[0].user_id,
          JSON.stringify({ withdrawalId, rejectReason }),
        ],
      );
      return { ok: true };
    });
    response.json(result);
  } catch (error) {
    next(error);
  }
});

app.get("/api/admin/funds", async (_request, response, next) => {
  try {
    response.json((await query("SELECT * FROM investment_funds ORDER BY sort_order")).rows);
  } catch (error) {
    next(error);
  }
});

app.post("/api/admin/funds/save", async (request, response, next) => {
  try {
    const data = request.body ?? {};
    const nameAr = data.nameAr ?? data.name_ar;
    const nameEn = data.nameEn ?? data.name_en;
    const taglineAr = data.taglineAr ?? data.tagline_ar;
    const durationDays = data.durationDays ?? data.duration_days;
    const profitPercent = data.profitPercent ?? data.profit_percent;
    const minAmount = data.minAmount ?? data.min_amount ?? 5;
    if (typeof nameAr !== "string" || !nameAr.trim() ||
        typeof nameEn !== "string" || !nameEn.trim() ||
        !Number.isInteger(Number(durationDays)) || Number(durationDays) <= 0 ||
        !Number.isFinite(Number(profitPercent)) || Number(profitPercent) < 0 ||
        !Number.isFinite(Number(minAmount)) || Number(minAmount) < 0 ||
        (!data.id && (typeof data.code !== "string" || !data.code.trim()))) {
      return response.status(400).json({ message: "INVALID_ADMIN_INPUT" });
    }
    if (data.id) {
      const updated = await query(
        "UPDATE investment_funds SET name_ar=$1,name_en=$2,tagline_ar=$3,duration_days=$4,profit_percent=$5,min_amount=$6,accent=COALESCE($7,accent),is_active=$8,code=COALESCE($10,code) WHERE id=$9 RETURNING id",
        [
          nameAr,
          nameEn,
          taglineAr,
          durationDays,
          profitPercent,
          minAmount,
          data.accent,
          data.isActive ?? data.is_active ?? true,
          data.id,
          data.code,
        ],
      );
      if (!updated.rowCount) return response.status(404).json({ message: "ADMIN_RECORD_NOT_FOUND" });
    } else {
      await query(
        "INSERT INTO investment_funds (code,name_ar,name_en,tagline_ar,duration_days,profit_percent,min_amount,accent,is_active,sort_order) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,99)",
        [
          data.code,
          nameAr,
          nameEn,
          taglineAr,
          durationDays,
          profitPercent,
          minAmount,
          data.accent ?? "blue",
          data.isActive ?? data.is_active ?? true,
        ],
      );
    }
    response.json({ ok: true });
  } catch (error) {
    next(error);
  }
});

app.get("/api/admin/vip-packages", async (_request, response, next) => {
  try {
    response.json((await query("SELECT * FROM vip_packages ORDER BY level")).rows);
  } catch (error) {
    next(error);
  }
});

app.post("/api/admin/vip-packages/save", async (request, response, next) => {
  try {
    const data = request.body ?? {};
    const name = typeof data.name === "string" ? data.name.trim() : "";
    const price = Number(data.price);
    const dailyProfit = Number(data.dailyProfit ?? data.daily_profit);
    const dailyTasks = Number(data.dailyTasks ?? data.daily_tasks);
    const taskReward = Number(data.taskReward ?? data.task_reward);
    const durationDays = Number(data.durationDays ?? data.duration_days ?? 365);
    const isActive = data.isActive ?? data.is_active ?? true;
    const hasId = data.id !== undefined && data.id !== null;

    if (
      !name ||
      name.length > 80 ||
      (hasId && (typeof data.id !== "string" || !data.id.trim())) ||
      !Number.isFinite(price) ||
      price <= 0 ||
      !Number.isFinite(dailyProfit) ||
      dailyProfit < 0 ||
      !Number.isInteger(dailyTasks) ||
      dailyTasks < 1 ||
      !Number.isFinite(taskReward) ||
      taskReward < 0 ||
      !Number.isInteger(durationDays) ||
      durationDays < 1 ||
      typeof isActive !== "boolean"
    ) {
      return response.status(400).json({ message: "INVALID_ADMIN_INPUT" });
    }

    if (hasId) {
      const updated = await query(
        `UPDATE vip_packages
         SET name=$1, price=$2, daily_profit=$3, daily_tasks=$4, task_reward=$5,
             duration_days=$6, accent=COALESCE($7,accent), is_active=$8
         WHERE id=$9`,
        [name, price, dailyProfit, dailyTasks, taskReward, durationDays, data.accent, isActive, data.id],
      );
      if (!updated.rowCount) return response.status(404).json({ message: "ADMIN_RECORD_NOT_FOUND" });
      response.json({ ok: true });
      return;
    }

    const created = await withTransaction(async (client) => {
      await client.query("LOCK TABLE vip_packages IN SHARE ROW EXCLUSIVE MODE");
      const nextLevel = await client.query<{ level: number }>(
        "SELECT COALESCE(MAX(level), 0) + 1 AS level FROM vip_packages",
      );
      const level = Number(nextLevel.rows[0]?.level);
      const inserted = await client.query<{ id: string; level: number }>(
        `INSERT INTO vip_packages
           (level, name, price, daily_profit, daily_tasks, task_reward, duration_days, is_active)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
         RETURNING id, level`,
        [level, name, price, dailyProfit, dailyTasks, taskReward, durationDays, isActive],
      );
      return inserted.rows[0];
    });
    response.status(201).json({ ok: true, ...created });
  } catch (error) {
    next(error);
  }
});

app.get("/api/admin/tasks", async (_request, response, next) => {
  try {
    response.json((await query("SELECT * FROM tasks ORDER BY sort_order")).rows);
  } catch (error) {
    next(error);
  }
});

function parseYoutubeVideoId(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const input = value.trim();
  if (/^[A-Za-z0-9_-]{11}$/.test(input)) return input;
  try {
    const url = new URL(input);
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    if (host === "youtu.be") {
      const id = url.pathname.split("/").filter(Boolean)[0];
      return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
    }
    if (["youtube.com", "m.youtube.com", "youtube-nocookie.com"].includes(host)) {
      const pathId = url.pathname.match(/^\/(?:embed|shorts|live)\/([A-Za-z0-9_-]{11})/i)?.[1];
      const id = url.searchParams.get("v") ?? pathId;
      return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
    }
  } catch {
    return null;
  }
  return null;
}

app.post("/api/admin/tasks/save", async (request, response, next) => {
  try {
    const data = request.body ?? {};
    const taskNumber = Number(data.taskNumber ?? data.task_number);
    const youtubeId = parseYoutubeVideoId(
      data.youtubeId ?? data.youtube_id ?? data.videoUrl ?? data.video_url,
    );
    const durationSeconds = Number(data.durationSeconds ?? data.duration_seconds ?? 10);
    const sortOrder = Number(data.sortOrder ?? data.sort_order ?? taskNumber);
    const isActive = data.isActive ?? data.is_active ?? true;
    const title = typeof data.title === "string" ? data.title.trim() : "";
    const description = typeof data.description === "string" ? data.description.trim() : "";
    if (
      !title ||
      title.length > 120 ||
      description.length > 1000 ||
      !Number.isInteger(taskNumber) ||
      taskNumber < 1 ||
      !Number.isInteger(durationSeconds) ||
      durationSeconds < 5 ||
      durationSeconds > 3600 ||
      !Number.isInteger(sortOrder) ||
      sortOrder < 0 ||
      !youtubeId ||
      typeof isActive !== "boolean"
    ) {
      return response.status(400).json({ message: "INVALID_TASK_INPUT" });
    }
    if (data.id !== undefined && typeof data.id !== "string") {
      return response.status(400).json({ message: "INVALID_TASK_ID" });
    }
    if (data.id) {
      const updated = await query(
        "UPDATE tasks SET task_number=$1,title=$2,description=$3,youtube_id=$4,duration_seconds=$5,sort_order=$6,is_active=$7 WHERE id=$8",
        [
          taskNumber,
          title,
          description,
          youtubeId,
          durationSeconds,
          sortOrder,
          isActive,
          data.id,
        ],
      );
      if (!updated.rowCount) return response.status(404).json({ message: "TASK_NOT_FOUND" });
    } else {
      await query(
        "INSERT INTO tasks (task_number,title,description,youtube_id,duration_seconds,sort_order,is_active) VALUES ($1,$2,$3,$4,$5,$6,$7)",
        [taskNumber, title, description, youtubeId, durationSeconds, sortOrder, isActive],
      );
    }
    response.json({ ok: true });
  } catch (error) {
    next(error);
  }
});

app.post("/api/admin/tasks/status", async (request, response, next) => {
  try {
    await query("UPDATE tasks SET is_active=$1 WHERE id=$2", [
      request.body?.isActive ?? request.body?.is_active,
      request.body?.taskId,
    ]);
    response.json({ ok: true });
  } catch (error) {
    next(error);
  }
});

app.get("/api/admin/wheel", async (_request, response, next) => {
  try {
    response.json((await query("SELECT * FROM lucky_wheel_configs ORDER BY sort_order")).rows);
  } catch (error) {
    next(error);
  }
});

app.post("/api/admin/wheel/save", async (request, response, next) => {
  try {
    const data = request.body ?? {};
    const label = data.label ?? data.label_ar;
    const prizeType = data.prizeType ?? data.prize_type;
    const prizeValue = data.prizeValue ?? data.prize_value ?? data.amount ?? 0;
    const probability = data.probability ?? data.probabilityWeight ?? 0;
    if (typeof label !== "string" || !label.trim() ||
        !Number.isFinite(Number(prizeValue)) || Number(prizeValue) < 0 ||
        !Number.isFinite(Number(probability)) || Number(probability) < 0 || Number(probability) > 100) {
      return response.status(400).json({ message: "INVALID_ADMIN_INPUT" });
    }
    const isActive = data.isActive ?? data.is_active ?? true;
    if (data.id) {
      const updated = await query(
        "UPDATE lucky_wheel_configs SET label_ar=$1,prize_type=COALESCE($2,prize_type),prize_value=$3,probability=$4,icon=COALESCE($5,icon),accent=COALESCE($6,accent),is_active=$7 WHERE id=$8",
        [
          label,
          prizeType,
          prizeValue,
          probability,
          data.icon ?? null,
          data.accent ?? data.color,
          isActive,
          data.id,
        ],
      );
      if (!updated.rowCount) return response.status(404).json({ message: "ADMIN_RECORD_NOT_FOUND" });
    } else {
      await query(
        "INSERT INTO lucky_wheel_configs (label_ar,prize_type,prize_value,probability,icon,accent,is_active,sort_order) VALUES ($1,$2,$3,$4,$5,$6,$7,99)",
        [
          label,
          prizeType ?? "cash",
          prizeValue,
          probability,
          data.icon ?? null,
          data.accent ?? data.color ?? "blue",
          isActive,
        ],
      );
    }
    response.json({ ok: true });
  } catch (error) {
    next(error);
  }
});

app.get("/api/admin/settings", async (_request, response, next) => {
  try {
    response.json(await getSettings());
  } catch (error) {
    next(error);
  }
});

app.post("/api/admin/settings/save", async (request, response, next) => {
  try {
    const settings = request.body?.settings ?? request.body ?? {};
    for (const [key, value] of Object.entries(settings)) {
      await query(
        "INSERT INTO platform_settings (key,value,is_public) VALUES ($1,$2,true) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value,updated_at=now()",
        [key, String(value)],
      );
    }
    response.json({ ok: true });
  } catch (error) {
    next(error);
  }
});

app.post("/api/admin/notifications", async (request, response, next) => {
  try {
    const data = request.body ?? {};
    const result = await query(
      "INSERT INTO notifications (user_id,title_ar,body_ar,link) SELECT id,$1,$2,$3 FROM users",
      [data.title, data.message, data.actionUrl ?? null],
    );
    response.json({ ok: true, sentCount: result.rowCount ?? 0 });
  } catch (error) {
    next(error);
  }
});

app.get("/api/admin/audit-logs", async (_request, response, next) => {
  try {
    const result = await query(
      "SELECT a.id,a.action,a.target_user_id,a.details,a.created_at,u.email AS admin_email FROM admin_actions a JOIN users u ON u.id=a.admin_id ORDER BY a.created_at DESC",
    );
    response.json(
      result.rows.map((row) => ({
        ...row,
        target_table: "users",
        target_id: row.target_user_id,
      })),
    );
  } catch (error) {
    next(error);
  }
});

app.use(
  (
    error: unknown,
    _request: express.Request,
    response: express.Response,
    _next: express.NextFunction,
  ) => {
    const status = Number((error as { status?: number }).status ?? 500);
    if (status === 401 && error instanceof Error && error.message === "UNAUTHORIZED") {
      clearSessionCookie(response);
    }
    if (status >= 500) console.error(error);
    response
      .status(status)
      .json({ message: error instanceof Error ? error.message : "INTERNAL_SERVER_ERROR" });
  },
);

async function initDatabase() {
  const connectionString =
    process.env.NODE_ENV === "production"
      ? process.env.POSTGRES_URL || process.env.DATABASE_URL
      : process.env.VALORIZA_DEV_DATABASE_URL ||
        process.env.DATABASE_URL ||
        process.env.POSTGRES_URL;
  if (!connectionString) {
    throw new Error("No POSTGRES_URL or DATABASE_URL provided; backend cannot start.");
  }
  try {
    // Required by team/rewards queries in every runtime, including serverless.
    // Additive and idempotent: never delete or re-create existing customer data.
    await ensureTeamMilestoneSchema();
    await ensureDailyRewardSchema();
    await ensureWalletLedgerSchema();
    await ensureWithdrawalAddressOwnershipSchema();
    await ensureAdminPasswordResetSchema();
    // Environment passwords only bootstrap missing accounts. Existing hashes
    // remain database-authoritative across serverless cold starts.
    const adminEmail = normalizeEmail(process.env.ADMIN_EMAIL || "adminvaloriza@vercel.com");
    const adminPassword = process.env.ADMIN_PASSWORD;
    const syncAdminPassword = process.env.ADMIN_PASSWORD_SYNC === "true";
    const previousAdminEmail = process.env.ADMIN_PREVIOUS_EMAIL?.trim();
    const migrateAdminIdentity = syncAdminPassword && Boolean(previousAdminEmail);
    if (migrateAdminIdentity && !adminPassword) {
      throw new Error("ADMIN_PASSWORD_SYNC requires ADMIN_PASSWORD to be configured.");
    }
    if (
      migrateAdminIdentity &&
      adminPassword &&
      Buffer.byteLength(adminPassword, "utf8") > 72
    ) {
      throw new Error("ADMIN_PASSWORD must be at most 72 UTF-8 bytes.");
    }
    if (migrateAdminIdentity && adminPassword && previousAdminEmail) {
      const changed = await withTransaction((client) =>
        recoverPrimaryAdmin(client, {
          previousEmail: previousAdminEmail,
          email: adminEmail,
          password: adminPassword,
        }),
      );
      if (changed) {
        console.warn(
          "[AUTH_ADMIN_ACCOUNT_RESET] existing admin credentials updated; previous sessions revoked",
        );
      }
    }
    const adminCheck = await query<{ id: string; profile_id: string | null }>(
      `SELECT u.id, p.id AS profile_id FROM users u
       LEFT JOIN profiles p ON p.id=u.id
       WHERE lower(btrim(translate(u.email, $2, ''))) = $1`,
      [adminEmail, EMAIL_FORMAT_CHARACTERS],
    );
    if (adminCheck.rows.length > 1) {
      throw new Error("Primary admin email matches multiple accounts; refusing to choose an account.");
    }
    let adminId = adminCheck.rows[0]?.id;

    const existingAdmin = await query(
      `SELECT p.id FROM profiles p
       WHERE EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id=p.id AND r.role='admin')
          OR EXISTS (SELECT 1 FROM admin_users a WHERE a.user_id=p.id)
       LIMIT 1`,
    );
    if ((adminId && !adminCheck.rows[0].profile_id) || (!adminId && existingAdmin.rowCount)) {
      // A configuration change is not permission to create a replacement
      // administrator. Keep serving existing accounts; require explicit recovery.
      console.warn(
        "[AUTH_ADMIN_CONFIGURATION_MISMATCH] configured admin account is missing or incomplete; existing accounts remain available; use explicit admin recovery",
      );
    } else if (!adminId && adminPassword) {
      if (Buffer.byteLength(adminPassword, "utf8") > 72) {
        throw new Error("ADMIN_PASSWORD must be at most 72 UTF-8 bytes.");
      }
      const adminHash = await hashPassword(adminPassword);
      adminId = await withTransaction(async (client) => {
        const res = await client.query<{ id: string }>(
          `INSERT INTO users (email, password_hash) VALUES ($1, $2) RETURNING id`,
          [adminEmail, adminHash],
        );
        const newId = res.rows[0].id;
        const suffix = newId.replace(/-/g, "").slice(0, 12);
        await client.query(
          `INSERT INTO profiles (id, username, email, referral_code) VALUES ($1,$2,$3,$4)`,
          [newId, `admin_${suffix}`, adminEmail, `AD${suffix}`],
        );
        await client.query("INSERT INTO wallets (user_id, balance) VALUES ($1,0)", [newId]);
        await client.query("INSERT INTO user_roles (user_id, role) VALUES ($1,'admin')", [newId]);
        await client.query("INSERT INTO admin_users (user_id) VALUES ($1)", [newId]);
        return newId;
      });
      console.log("Primary admin account provisioned.");
    } else if (!adminId) {
      console.warn("Primary admin provisioning skipped because ADMIN_PASSWORD is not configured.");
    } else {
      await withTransaction(async (client) => {
        await client.query(
          "INSERT INTO user_roles (user_id, role) VALUES ($1, 'admin') ON CONFLICT (user_id, role) DO NOTHING",
          [adminId],
        );
        await client.query(
          "INSERT INTO admin_users (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING",
          [adminId],
        );
        await client.query(
          "DELETE FROM user_roles WHERE role = 'admin' AND user_id <> $1",
          [adminId],
        );
        await client.query("DELETE FROM admin_users WHERE user_id <> $1", [adminId]);
      });
      console.log(`👑 Primary admin verified: ${adminEmail}`);
    }

    // Ensure default user exists
    const userEmail = (process.env.USER_EMAIL || "user@valoriza.com").trim().toLowerCase();
    const userPassword = process.env.USER_PASSWORD;
    const userCheck = await query("SELECT id FROM users WHERE email = $1", [userEmail]);
    if (!userCheck.rowCount && userPassword) {
      const userHash = await hashPassword(userPassword);
      const res = await query<{ id: string }>(
        `INSERT INTO users (email, password_hash) VALUES ($1, $2) RETURNING id`,
        [userEmail, userHash],
      );
      const uId = res.rows[0].id;
      await query(
        `INSERT INTO profiles (id, username, email, referral_code)
         VALUES ($1, 'valoriza_user', $2, 'VALORIZAUSER')
         ON CONFLICT (id) DO UPDATE SET email = EXCLUDED.email`,
        [uId, userEmail],
      );
      await query(
        "INSERT INTO wallets (user_id, balance) VALUES ($1, 0) ON CONFLICT (user_id) DO NOTHING",
        [uId],
      );
      await query(
        "INSERT INTO user_roles (user_id, role) VALUES ($1, 'user') ON CONFLICT (user_id, role) DO NOTHING",
        [uId],
      );
      console.log("Default test user provisioned.");
    }

    // Seed default investment funds if empty
    const fundsCount = await query("SELECT count(*)::int as count FROM investment_funds");
    if ((fundsCount.rows[0]?.count ?? 0) === 0) {
      const funds = [
        [
          "MUMBAI",
          "صندوق مومباي",
          "MUMBAI FUND",
          "استثمار ذكي .. لعوائد أسرع",
          3,
          3.08,
          5,
          "cyan",
          1,
        ],
        [
          "NEWMEXICO",
          "صندوق نيو مكسيكو",
          "NEW MEXICO FUND",
          "فرص أكبر .. لمستقبل أكثر استقراراً",
          10,
          4.2,
          5,
          "blue",
          2,
        ],
        ["GXR", "صندوق GXR", "GXR FUND", "استثمار عالمي .. بعوائد مستقرة", 30, 6.4, 5, "gold", 3],
        [
          "NBL",
          "صندوق NBL",
          "NBL FUND",
          "نمو مستدام .. لثروتك المستقبلية",
          160,
          10.8,
          5,
          "purple",
          4,
        ],
      ];
      for (const fund of funds) {
        await query(
          `INSERT INTO investment_funds (code, name_ar, name_en, tagline_ar, duration_days, profit_percent, min_amount, accent, sort_order)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT (code) DO NOTHING`,
          fund,
        );
      }
    }

    // Seed default VIP packages if empty
    const vipCount = await query("SELECT count(*)::int as count FROM vip_packages");
    if ((vipCount.rows[0]?.count ?? 0) === 0) {
      const vip = [
        [1, "VIP 1", 13, 0.5, 2, 0.25, "green", true],
        [2, "VIP 2", 27, 1.2, 3, 0.4, "blue", true],
        [3, "VIP 3", 61, 2.9, 4, 0.725, "purple", true],
        [4, "VIP 4", 131, 6.45, 5, 1.29, "gold", true],
        [5, "VIP 5", 273, 13.5, 6, 2.25, "pink", true],
        [6, "VIP 6", 403, 20, 7, 2.857, "emerald", true],
        [7, "VIP 7", 540, 26.85, 8, 3.356, "silver", false],
      ];
      for (const plan of vip) {
        await query(
          `INSERT INTO vip_packages (level, name, price, daily_profit, daily_tasks, task_reward, accent, is_active)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (level) DO NOTHING`,
          plan,
        );
      }
    }

    await withTransaction(async (client) => {
      await client.query(`
        CREATE TABLE IF NOT EXISTS valoriza_data_migrations (
          name text PRIMARY KEY,
          applied_at timestamptz NOT NULL DEFAULT now()
        )
      `);
      const migration = await client.query(
        `INSERT INTO valoriza_data_migrations (name)
         VALUES ('vip-plan-reference-values-v1')
         ON CONFLICT (name) DO NOTHING
         RETURNING name`,
      );
      if (migration.rowCount) {
        await client.query(
          `UPDATE vip_packages
           SET daily_profit = 6.45, task_reward = 1.29
           WHERE level = 4 AND daily_profit = 6.4 AND task_reward = 1.28`,
        );
        await client.query("UPDATE vip_packages SET is_active = false WHERE level = 7");
      }
    });

    // Seed default platform settings if empty or missing new settings
    const settings: [string, string, string, boolean][] = [
      ["min_deposit", "10", "الحد الأدنى للإيداع بالدولار", true],
      ["min_withdrawal", "6", "الحد الأدنى للسحب بالدولار", true],
      ["withdrawal_fee_percent", "10", "نسبة رسوم السحب", true],
      ["withdrawal_start_hour", "09:00", "بداية وقت السحب", true],
      ["withdrawal_end_hour", "16:00", "نهاية وقت السحب", true],
      ["withdrawals_enabled", "true", "تفعيل السحب", true],
      ["tasks_enabled", "true", "تفعيل المهام اليومية", true],
      ["telegram_group_url", "https://t.me/valoriza_official", "رابط مجموعة Telegram", true],
      ["whatsapp_group_url", "https://chat.whatsapp.com/valoriza", "رابط مجموعة WhatsApp", true],
      ["min_investment", "5", "الحد الأدنى للاستثمار", true],
      ["daily_login_reward", "0.11", "مكافأة تسجيل الدخول اليومية", true],
      ["referral_rate_l1", "0.08", "عمولة المستوى الأول", true],
      ["referral_rate_l2", "0.04", "عمولة المستوى الثاني", true],
      ["referral_rate_l3", "0.01", "عمولة المستوى الثالث", true],
      ["daily_spins", "1", "فرص عجلة الحظ", true],
    ];
    for (const setting of settings) {
      await query(
        `INSERT INTO platform_settings (key, value, description_ar, is_public)
         VALUES ($1,$2,$3,$4) ON CONFLICT (key) DO NOTHING`,
        setting,
      );
    }

    // Ensure 9 lucky wheel configs
    const wheelCount = await query("SELECT count(*)::int as count FROM lucky_wheel_configs");
    if ((wheelCount.rows[0]?.count ?? 0) === 0) {
      await query(`
        INSERT INTO lucky_wheel_configs (label_ar, prize_type, prize_value, probability, icon, accent, sort_order, is_active) VALUES
          ('حظ سعيد', 'none', 0, 25, '🍀', 'blue', 1, true),
          ('حظ سعيد', 'none', 0, 25, '🎯', 'blue', 2, true),
          ('0.5 دولار', 'cash', 0.5, 10, '💵', 'green', 3, true),
          ('1 دولار', 'cash', 1.0, 10, '💰', 'green', 4, true),
          ('2 دولار', 'cash', 2.0, 5, '🪙', 'purple', 5, true),
          ('هاتف نقال', 'item', 0, 0, '📱', 'red', 6, true),
          ('48 دولار', 'cash', 48.0, 0, '💎', 'gold', 7, true),
          ('4 دولار', 'cash', 4.0, 0, '🎁', 'purple', 8, true),
          ('العضوية المميزة', 'vip', 0, 0, '👑', 'gold', 9, true)
      `);
    }

    // Ensure 14 YouTube tasks
    const taskCount = await query("SELECT count(*)::int as count FROM tasks");
    if ((taskCount.rows[0]?.count ?? 0) === 0) {
      await query(`
        INSERT INTO tasks (task_number, title, description, youtube_id, duration_seconds, sort_order, is_active) VALUES
          (1, 'مهمة إعلانية 1', 'شاهد مقطع الفيديو الترويجي لإكمال المهمة وكسب المكافأة', '66Z_Rgwrh7E', 10, 1, true),
          (2, 'مهمة إعلانية 2', 'شاهد مقطع الفيديو الترويجي لإكمال المهمة وكسب المكافأة', '-RuSqMYcQK0', 10, 2, true),
          (3, 'مهمة إعلانية 3', 'شاهد مقطع الفيديو الترويجي لإكمال المهمة وكسب المكافأة', 'z4LaVLItrKc', 10, 3, true),
          (4, 'مهمة إعلانية 4', 'شاهد مقطع الفيديو الترويجي لإكمال المهمة وكسب المكافأة', 'eaPCE8XqaRA', 10, 4, true),
          (5, 'مهمة إعلانية 5', 'شاهد مقطع الفيديو الترويجي لإكمال المهمة وكسب المكافأة', 'DhRKKs71xP8', 10, 5, true),
          (6, 'مهمة إعلانية 6', 'شاهد مقطع الفيديو الترويجي لإكمال المهمة وكسب المكافأة', 'ygLLiNT2AIQ', 10, 6, true),
          (7, 'مهمة إعلانية 7', 'شاهد مقطع الفيديو الترويجي لإكمال المهمة وكسب المكافأة', 'Tlnl6w8OtQs', 10, 7, true),
          (8, 'مهمة إعلانية 8', 'شاهد مقطع الفيديو الترويجي لإكمال المهمة وكسب المكافأة', 'SfXQw0hu73Y', 10, 8, true),
          (9, 'مهمة إعلانية 9', 'شاهد مقطع الفيديو الترويجي لإكمال المهمة وكسب المكافأة', 'ELF0AM4Jrm0', 10, 9, true),
          (10, 'مهمة إعلانية 10', 'شاهد مقطع الفيديو الترويجي لإكمال المهمة وكسب المكافأة', '3cQ-9D8ofHw', 10, 10, true),
          (11, 'مهمة إعلانية 11', 'شاهد مقطع الفيديو الترويجي لإكمال المهمة وكسب المكافأة', 'L8EZdwAbjQA', 10, 11, true),
          (12, 'مهمة إعلانية 12', 'شاهد مقطع الفيديو الترويجي لإكمال المهمة وكسب المكافأة', 'I3-lMkyTsc8', 10, 12, true),
          (13, 'مهمة إعلانية 13', 'شاهد مقطع الفيديو الترويجي لإكمال المهمة وكسب المكافأة', '39f20_0tgz0', 10, 13, true),
          (14, 'مهمة إعلانية 14', 'شاهد مقطع الفيديو الترويجي لإكمال المهمة وكسب المكافأة', 'hmSxy2JKTPw', 10, 14, true)
      `);
    }
  } catch (err) {
    console.error("❌ initDatabase error:", err);
    throw err;
  }
}

let backendInitialization: Promise<void> | undefined;

export function initializeBackend(): Promise<void> {
  if (!backendInitialization) {
    backendInitialization = (async () => {
      const isolatedDevelopmentDatabase =
        process.env.NODE_ENV !== "production" &&
        Boolean(process.env.VALORIZA_DEV_DATABASE_URL);
      if (
        (process.env.NODE_ENV === "production" &&
          (process.env.POSTGRES_URL || process.env.DATABASE_URL)) ||
        isolatedDevelopmentDatabase
      ) {
        await applySafeDatabaseSchema();
      }
      await initDatabase();
    })().catch((error) => {
      backendInitialization = undefined;
      throw error;
    });
  }
  return backendInitialization;
}

export async function runScheduledSettlementJobs(): Promise<void> {
  await runTeamMilestoneSettlementJob();
  await runInvestmentSettlementJob();
}

if (!process.env.VERCEL && process.env.NETLIFY !== "true" && process.env.NETLIFY !== "1") {
  const server = createServer(app);
  let settlementTimer: NodeJS.Timeout | undefined;
  server.listen(port, "0.0.0.0", async () => {
    console.log(`Valoriza backend listening on port ${port}`);
    try {
      await initializeBackend();
      await runScheduledSettlementJobs();
      const intervalMs = Number(process.env.INVESTMENT_SETTLEMENT_INTERVAL_MS ?? 60_000);
      if (!Number.isFinite(intervalMs) || intervalMs < 1_000) {
        throw new Error("INVESTMENT_SETTLEMENT_INTERVAL_MS must be at least 1000.");
      }
      settlementTimer = setInterval(
        () =>
          void runInvestmentSettlementJob().catch((error) =>
            console.error("Investment settlement job failed:", error),
          ),
        intervalMs,
      );
      settlementTimer.unref();
    } catch (error) {
      console.error("Backend initialization failed:", error);
      server.close(() => process.exit(1));
    }
  });

  async function shutdown() {
    if (settlementTimer) clearInterval(settlementTimer);
    server.close();
    await pool.end();
  }
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}

export { app, initDatabase };
