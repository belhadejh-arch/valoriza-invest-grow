---
name: Referral commission ancestry
description: Source of truth for first-, second-, and third-level referral payouts.
---

Resolve commission recipients primarily from the `profiles.referred_by` sponsor chain, capped at three levels and protected against cycles. Use `referrals` rows as a fallback where legacy profile links are missing, and choose no more than one recipient per level or one payout per person.

Referral commissions are paid only when an invited member's deposit is approved. Activating or renewing VIP does not create another referral commission.

**Why:** The user explicitly requires deposit-only referral rewards and reported duplicate commission when a referred member activated VIP.

**How to apply:** Call commission distribution only for approved deposits. Use one recursive query over profile sponsor links, unioned with fallback referral rows. Keep the configured level rates unchanged, and do not backfill old activity into wallets unless the user explicitly authorizes it.
