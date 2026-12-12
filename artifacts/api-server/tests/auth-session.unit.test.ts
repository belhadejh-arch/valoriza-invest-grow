import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import test from "node:test";
import type { Request, Response } from "express";
import jwt from "jsonwebtoken";

test("session renewal is role-independent, finite, and isolated per device", async () => {
  const envKeys = [
    "NODE_ENV",
    "VALORIZA_DEV_DATABASE_URL",
    "DATABASE_URL",
    "POSTGRES_URL",
    "JWT_SECRET",
    "SESSION_SECRET",
    "SESSION_DAYS",
    "ADMIN_EMAIL",
  ] as const;
  const previousEnv = new Map(envKeys.map((key) => [key, process.env[key]]));
  process.env.NODE_ENV = "test";
  process.env.VALORIZA_DEV_DATABASE_URL = "postgresql://unit-test:unit-test@127.0.0.1:1/auth_unit";
  delete process.env.DATABASE_URL;
  delete process.env.POSTGRES_URL;
  process.env.SESSION_DAYS = "30";
  process.env.ADMIN_EMAIL = "session-admin@example.invalid";
  if (!process.env.JWT_SECRET && !process.env.SESSION_SECRET) {
    process.env.JWT_SECRET = randomBytes(32).toString("hex");
  }
  const secret = process.env.JWT_SECRET || process.env.SESSION_SECRET!;
  const dayMs = 24 * 60 * 60 * 1000;

  const [{ pool }, { createSession, destroySession, getAuthUser, requireAdmin, requireAuth }] =
    await Promise.all([
      import("../../../.migration-backup/backend/src/db.js"),
      import("../../../.migration-backup/backend/src/auth.js"),
    ]);

  type FakeSession = { user: { id: string; email: string; username: string; role: "admin" | "moderator" | "user" }; expiresAt: number };
  type FakeResult = { rows: Record<string, unknown>[]; rowCount: number };
  const sessions = new Map<string, FakeSession>();
  const users = new Map<string, FakeSession["user"]>();
  let renewalWrites = 0;
  let failSelect = false;
  const mutablePool = pool as unknown as {
    query: (text: string, values?: unknown[]) => Promise<FakeResult>;
  };
  const originalQuery = mutablePool.query;

  mutablePool.query = async (text, values = []) => {
    if (text.includes("FROM users u LEFT JOIN profiles p")) {
      if (failSelect) throw new Error("simulated database interruption");
      const userId = String(values[0]);
      const tokenHash = String(values[3]);
      const session = sessions.get(tokenHash);
      if (!session || session.user.id !== userId || session.expiresAt <= Date.now()) {
        return { rows: [], rowCount: 0 };
      }
      return {
        rows: [{ ...session.user, expires_at: new Date(session.expiresAt) }],
        rowCount: 1,
      };
    }

    if (text.startsWith("INSERT INTO sessions")) {
      const userId = String(values[0]);
      const tokenHash = String(values[1]);
      const user = users.get(userId);
      assert.ok(user, "session creation must reference an existing test identity");
      sessions.set(tokenHash, { user, expiresAt: Date.now() + Number(values[2]) * dayMs });
      return { rows: [], rowCount: 1 };
    }

    if (text.startsWith("UPDATE sessions")) {
      const tokenHash = String(values[0]);
      const session = sessions.get(tokenHash);
      const now = Date.now();
      if (
        session &&
        session.expiresAt > now &&
        session.expiresAt <= now + Number(values[2])
      ) {
        session.expiresAt = now + Number(values[1]) * dayMs;
        renewalWrites += 1;
        return { rows: [], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    }

    if (text.startsWith("DELETE FROM sessions WHERE token_hash = $1")) {
      return { rows: [], rowCount: sessions.delete(String(values[0])) ? 1 : 0 };
    }

    throw new Error(`Unexpected database operation in auth unit test: ${text}`);
  };

  const issueToken = (
    user: FakeSession["user"],
    expiresIn: number | string,
    sessionRemainingMs: number,
  ) => {
    const token = jwt.sign({ sub: user.id, jti: randomUUID() }, secret, { expiresIn });
    const tokenHash = createHash("sha256").update(token).digest("hex");
    users.set(user.id, user);
    sessions.set(tokenHash, { user, expiresAt: Date.now() + sessionRemainingMs });
    return token;
  };
  const requestFor = (token: string) => ({
    header: (name: string) => name.toLowerCase() === "authorization" ? `Bearer ${token}` : undefined,
    cookies: {},
  }) as unknown as Request;
  const createResponse = () => {
    const cookies: Array<{ name: string; value: string; options: Record<string, unknown> }> = [];
    const response = {
      cookie: (name: string, value: string, options: Record<string, unknown>) => {
        cookies.push({ name, value, options });
      },
      clearCookie: () => undefined,
    } as unknown as Response;
    return { response, cookies };
  };

  try {
    // Simulate sign-in without opening a database connection or writing rows.
    const admin = {
      id: randomUUID(),
      email: process.env.ADMIN_EMAIL!,
      username: "session-admin",
      role: "admin" as const,
    };
    users.set(admin.id, admin);
    const loginResponse = createResponse();
    const loginToken = await createSession(admin.id, loginResponse.response);
    assert.equal(loginResponse.cookies.length, 1);
    assert.equal(loginResponse.cookies[0].value, loginToken);
    assert.equal(loginResponse.cookies[0].options.maxAge, 30 * dayMs);
    const loginSession = createResponse();
    assert.equal(
      (await getAuthUser(requestFor(loginToken), loginSession.response))?.role,
      "admin",
    );
    assert.equal(loginSession.cookies[0]?.value, loginToken);

    // An expired JWT remains usable only while its server-side session is active.
    for (const role of ["user", "moderator", "admin"] as const) {
      const user = {
        id: randomUUID(),
        email: `${role}@example.invalid`,
        username: role,
        role,
      };
      const token = issueToken(user, -60, dayMs);
      const renewalResponse = createResponse();
      const resolved = await getAuthUser(requestFor(token), renewalResponse.response);
      assert.equal(resolved?.role, role);
      assert.equal(renewalResponse.cookies[0]?.value, token, `${role} cookie must remain signed in`);
      const hash = createHash("sha256").update(token).digest("hex");
      assert.ok(sessions.get(hash)!.expiresAt > Date.now() + 20 * dayMs);
    }

    // Concurrent API requests make one effective DB renewal for the same session.
    const concurrentAdminToken = issueToken(admin, -60, dayMs);
    const updatesBefore = renewalWrites;
    const concurrentUsers = await Promise.all(
      Array.from({ length: 4 }, () => getAuthUser(requestFor(concurrentAdminToken))),
    );
    assert.ok(concurrentUsers.every((user) => user?.role === "admin"));
    assert.equal(renewalWrites - updatesBefore, 1);

    // Four admin devices remain independent; logging out one token revokes only it.
    const deviceTokens = Array.from({ length: 4 }, () => issueToken(admin, "30d", 20 * dayMs));
    const deviceUsers = await Promise.all(
      deviceTokens.map((token) => requireAdmin(requestFor(token))),
    );
    assert.equal(deviceUsers.length, 4);
    await destroySession(requestFor(deviceTokens[0]), createResponse().response);
    assert.equal(await getAuthUser(requestFor(deviceTokens[0])), null);
    for (const token of deviceTokens.slice(1)) {
      assert.equal((await requireAdmin(requestFor(token))).role, "admin");
    }

    const ordinary = { ...admin, id: randomUUID(), role: "user" as const };
    const moderator = { ...admin, id: randomUUID(), role: "moderator" as const };
    const userToken = issueToken(ordinary, "30d", 20 * dayMs);
    const moderatorToken = issueToken(moderator, "30d", 20 * dayMs);
    assert.equal((await requireAuth(requestFor(userToken))).role, "user");
    assert.equal((await requireAuth(requestFor(moderatorToken))).role, "moderator");
    await assert.rejects(requireAdmin(requestFor(userToken)), /FORBIDDEN/);
    await assert.rejects(requireAdmin(requestFor(moderatorToken)), /FORBIDDEN/);

    const idleToken = issueToken(ordinary, "30d", -1);
    assert.equal(await getAuthUser(requestFor(idleToken)), null, "expired DB sessions remain finite");
    failSelect = true;
    await assert.rejects(getAuthUser(requestFor(userToken)), /simulated database interruption/);
  } finally {
    mutablePool.query = originalQuery.bind(pool);
    await pool.end();
    for (const [key, value] of previousEnv) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
