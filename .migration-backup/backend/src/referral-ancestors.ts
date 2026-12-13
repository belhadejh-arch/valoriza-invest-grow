import type { PoolClient } from "pg";

export interface ReferralAncestor {
  referrer_id: string;
  level: number;
}

/**
 * Resolve the payout chain from the canonical profile sponsor links, while
 * retaining materialized rows as a fallback for legacy profiles with no link.
 */
export async function loadReferralAncestors(
  client: PoolClient,
  referredUserId: string,
): Promise<ReferralAncestor[]> {
  const result = await client.query<ReferralAncestor>(
    `WITH RECURSIVE referral_chain AS (
       SELECT p.referred_by AS referrer_id,
              1::int AS level,
              ARRAY[p.id, p.referred_by] AS visited
       FROM profiles p
       WHERE p.id=$1
         AND p.referred_by IS NOT NULL
         AND p.referred_by<>p.id
       UNION ALL
       SELECT parent.referred_by AS referrer_id,
              chain.level+1 AS level,
              chain.visited || parent.referred_by AS visited
       FROM referral_chain chain
       JOIN profiles parent ON parent.id=chain.referrer_id
       WHERE chain.level<3
         AND parent.referred_by IS NOT NULL
         AND NOT parent.referred_by=ANY(chain.visited)
     ),
     candidates AS (
       SELECT referrer_id, level, 0 AS source_priority FROM referral_chain
       UNION ALL
       SELECT referrer_id, level, 1 AS source_priority
       FROM referrals
       WHERE referred_id=$1 AND level BETWEEN 1 AND 3
     ),
     ranked_by_level AS (
       SELECT referrer_id, level,
              row_number() OVER (PARTITION BY level ORDER BY source_priority, referrer_id) AS level_rank
       FROM candidates
       WHERE referrer_id<>$1
     ),
     unique_level AS (
       SELECT referrer_id, level FROM ranked_by_level WHERE level_rank=1
     ),
     ranked_recipients AS (
       SELECT referrer_id, level,
              row_number() OVER (PARTITION BY referrer_id ORDER BY level) AS recipient_rank
       FROM unique_level
     )
     SELECT referrer_id, level FROM ranked_recipients
     WHERE recipient_rank=1 ORDER BY level ASC`,
    [referredUserId],
  );
  return result.rows;
}
