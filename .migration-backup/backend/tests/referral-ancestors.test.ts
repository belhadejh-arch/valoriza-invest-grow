import assert from "node:assert/strict";
import test from "node:test";
import type { PoolClient } from "pg";
import { loadReferralAncestors } from "../src/referral-ancestors.js";

test("commission ancestors are resolved from the profile sponsor chain through level three", async () => {
  const referredUserId = "member-id";
  const expected = [
    { referrer_id: "direct-sponsor-id", level: 1 },
    { referrer_id: "second-level-sponsor-id", level: 2 },
    { referrer_id: "third-level-sponsor-id", level: 3 },
  ];
  let queryText = "";
  let queryCount = 0;
  const client = {
    async query(text: string, values: unknown[] = []) {
      queryText = text;
      queryCount += 1;
      assert.deepEqual(values, [referredUserId]);
      return { rows: expected, rowCount: expected.length };
    },
  } as unknown as PoolClient;

  const ancestors = await loadReferralAncestors(client, referredUserId);

  assert.equal(queryCount, 1);
  assert.match(queryText, /WITH RECURSIVE referral_chain/);
  assert.match(queryText, /profiles parent ON parent\.id=chain\.referrer_id/);
  assert.match(queryText, /chain\.level<3/);
  assert.match(queryText, /NOT parent\.referred_by=ANY\(chain\.visited\)/);
  assert.match(queryText, /FROM referrals\s+WHERE referred_id=\$1 AND level BETWEEN 1 AND 3/);
  assert.match(queryText, /PARTITION BY referrer_id ORDER BY level/);
  assert.deepEqual(ancestors, expected);
});
