import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Check, Copy, Crown, Gift, Share2, UserRound, Users } from "lucide-react";

import { AppHeader } from "@/components/valoriza/AppHeader";
import { BottomNav } from "@/components/valoriza/BottomNav";
import { getTeamData, type TeamPageData } from "@/lib/valoriza-pages.functions";
import { useI18n } from "@/lib/i18n";
import "./team-restore.css";

export const Route = createFileRoute("/_authenticated/team")({
  head: () => ({
    meta: [
      { title: "فريقي — Valoriza" },
      {
        name: "description",
        content: "معاً نحقق المزيد: إدارة فريقك وعمولات الإحالة على 3 مستويات.",
      },
      { property: "og:title", content: "فريقي — Valoriza" },
      { property: "og:description", content: "أعضاء فريقك وأرباح الإحالة." },
    ],
  }),
  component: TeamPage,
});

const money = (n: number, language: "ar" | "en" | "es") =>
  new Intl.NumberFormat(({ ar: "ar-DZ", en: "en-US", es: "es-ES" })[language], {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(n);

const levelKey = (level: number) =>
  level === 1 ? "team.level1" : level === 2 ? "team.level2" : "team.level3";

const levelsColor = {
  1: "team-level-one",
  2: "team-level-two",
  3: "team-level-three",
} as const;

function TeamPage() {
  const { t, isRTL, lang } = useI18n();
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [selectedLevelFilter, setSelectedLevelFilter] = useState<number | null>(null);
  const fetchData = useServerFn(getTeamData);
  const { data, error, isLoading, isError, refetch } = useQuery<TeamPageData>({
    queryKey: ["team"],
    queryFn: () => fetchData(),
    staleTime: 30_000,
    retry: 2,
    retryDelay: (attempt) => Math.min(1_000 * 2 ** attempt, 5_000),
    refetchOnReconnect: true,
    refetchOnWindowFocus: true,
  });

  const referralCode = data?.referralCode || "";
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const referralLink = referralCode
    ? `${origin}/?ref=${encodeURIComponent(referralCode)}`
    : "";
  const members = Array.isArray(data?.members) ? data.members : [];
  const totalMembers = data?.totalMembers;
  const totalInviteRewards = data?.teamRewards ?? data?.teamIncome;
  const levels = [1, 2, 3].map((level) => {
    const apiLevel = data?.levels?.find((item) => Number(item.level) === level);
    const configuredRate =
      level === 1 ? data?.rates?.l1 : level === 2 ? data?.rates?.l2 : data?.rates?.l3;
    return {
      level,
      members: Number(apiLevel?.members ?? 0),
      earnings: Number(apiLevel?.earnings ?? 0),
      ratePercent:
        apiLevel?.ratePercent ??
        (configuredRate === undefined ? "—" : `${Number((configuredRate * 100).toFixed(4))}%`),
    };
  });
  const filteredMembers =
    selectedLevelFilter === null
      ? members
      : members.filter((member) => Number(member.level) === selectedLevelFilter);

  async function copyCode() {
    if (!referralCode) return;
    try {
      await navigator.clipboard.writeText(referralCode);
      setCopiedCode(true);
      toast.success(t("common.copied"));
      window.setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      toast.error(t("common.error"));
    }
  }

  async function shareOrCopyLink() {
    if (!referralLink) return;
    if (typeof navigator !== "undefined" && navigator.share) {
      try {
        await navigator.share({
          title: "فريق فالوريزا",
          text: `رمز الدعوة الخاص بي: ${referralCode}`,
          url: referralLink,
        });
        return;
      } catch {
        // Fall back to copying the same real referral link.
      }
    }
    try {
      await navigator.clipboard.writeText(referralLink);
      setCopiedLink(true);
      toast.success(t("common.copied"));
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      toast.error(t("common.error"));
    }
  }

  return (
    <div
      className="min-h-screen bg-background pb-28 text-foreground md:pb-12"
      dir={isRTL ? "rtl" : "ltr"}
    >
      <AppHeader />
      <main className="team-restore mx-auto w-full max-w-5xl space-y-3 px-2.5 py-3 sm:px-5 sm:py-5">
        <section className="team-referral-card">
          <div className="team-referral-field">
            <div className="team-referral-heading">{t("team.inviteLink")}</div>
            <div className="team-referral-value" dir="ltr">
              <span className="truncate">{isLoading ? "…" : referralLink || "—"}</span>
              <button
                type="button"
                onClick={shareOrCopyLink}
                disabled={!referralLink}
                aria-label={copiedLink ? t("common.copied") : t("team.copyLink")}
                className="team-icon-button"
              >
                {copiedLink ? <Check /> : <Copy />}
              </button>
            </div>
          </div>
          <div className="team-referral-field">
            <div className="team-referral-heading">{t("team.inviteCode")}</div>
            <div className="team-referral-value team-referral-code" dir="ltr">
              <button
                type="button"
                onClick={copyCode}
                disabled={!referralCode}
                aria-label={copiedCode ? t("common.copied") : t("team.copyCode")}
                className="team-icon-button"
              >
                {copiedCode ? <Check /> : <Copy />}
              </button>
              <strong>{isLoading ? "…" : referralCode || "—"}</strong>
              <span className="w-7" aria-hidden="true" />
            </div>
          </div>
          <button
            type="button"
            onClick={shareOrCopyLink}
            disabled={!referralLink}
            className="team-share-button"
          >
            <Share2 aria-hidden="true" />
            <span>{copiedLink ? t("common.copied") : t("team.shareLink")}</span>
          </button>
        </section>

        <section className="team-summary-grid" aria-label={t("team.totalTeamRewards")}>
          <article className="team-summary-card">
            <span className="team-summary-icon"><Users aria-hidden="true" /></span>
            <span className="team-summary-label">{t("team.totalMembers")}</span>
            <strong>
              {isLoading || isError || typeof totalMembers !== "number" || !Number.isFinite(totalMembers)
                ? "—"
                : totalMembers.toLocaleString(lang === "ar" ? "ar-DZ" : lang === "es" ? "es-ES" : "en-US")}
            </strong>
          </article>
          <article className="team-summary-card team-summary-rewards">
            <span className="team-summary-icon"><Gift aria-hidden="true" /></span>
            <span className="team-summary-label">{t("team.totalTeamRewards")}</span>
            <strong>
              {isLoading || isError || typeof totalInviteRewards !== "number" || !Number.isFinite(totalInviteRewards)
                ? "—"
                : money(totalInviteRewards, lang)}
            </strong>
          </article>
        </section>

        {isError && (
          <div role="alert" className="team-error">
            <p>
              {error instanceof Error && error.message.toUpperCase().includes("UNAUTHORIZED")
                ? t("team.sessionExpired")
                : error instanceof Error && error.message.toUpperCase().includes("FORBIDDEN")
                  ? t("team.permissionError")
                  : t("team.loadError")}
            </p>
            <button type="button" onClick={() => void refetch()}>
              {t("common.retry")}
            </button>
          </div>
        )}

        <section aria-labelledby="team-levels-title" className="space-y-2">
          <h1 id="team-levels-title" className="team-restore-title">
            <Crown aria-hidden="true" />
            <span>{t("team.referralLevels")}</span>
            <Crown aria-hidden="true" />
          </h1>
          <div className="grid grid-cols-3 gap-2 sm:gap-3">
            {levels.map((level) => (
              <button
                key={level.level}
                type="button"
                aria-pressed={selectedLevelFilter === level.level}
                onClick={() =>
                  setSelectedLevelFilter(
                    selectedLevelFilter === level.level ? null : level.level,
                  )
                }
                className={`team-level-card ${levelsColor[level.level as 1 | 2 | 3]} ${
                  selectedLevelFilter === level.level ? "team-level-selected" : ""
                }`}
              >
                <span className="team-level-heading">{t(levelKey(level.level))}</span>
                <span className="team-level-stat">
                  <span>{t("team.members")}</span>
                  <strong>{isLoading || isError ? "—" : level.members}</strong>
                </span>
                <span className="team-level-stat">
                  <span>{t("team.earnings")}</span>
                  <strong>{isLoading || isError ? "—" : money(level.earnings, lang)}</strong>
                </span>
              </button>
            ))}
          </div>
        </section>

        <section aria-labelledby="team-reward-rates-title" className="space-y-2">
          <h2 id="team-reward-rates-title" className="team-rate-title">
            <Gift aria-hidden="true" />
            <span>{t("team.referralRewardRates")}</span>
          </h2>
          <div className="grid grid-cols-3 gap-2 sm:gap-3">
            {levels.map((level) => (
              <div
                key={level.level}
                className={`team-rate-card ${levelsColor[level.level as 1 | 2 | 3]}`}
              >
                <span>{levelKey(level.level) && t(levelKey(level.level))}</span>
                <strong>{level.ratePercent}</strong>
              </div>
            ))}
          </div>
        </section>

        <section className="team-members-card" aria-labelledby="team-members-title">
          <h2 id="team-members-title" className="team-members-heading">
            {t("team.teamMembers")}
            {selectedLevelFilter !== null && (
              <button type="button" onClick={() => setSelectedLevelFilter(null)}>
                {t("team.viewAllLevels")}
              </button>
            )}
          </h2>
          {isLoading ? (
            <p className="p-6 text-center text-sm text-muted-foreground">{t("common.loading")}</p>
          ) : filteredMembers.length === 0 ? (
            <p className="p-6 text-center text-sm text-muted-foreground">
              {selectedLevelFilter !== null ? t("team.noMembersInLevel") : t("team.noMembers")}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="team-members-table">
                <thead>
                  <tr>
                    <th scope="col">#</th>
                    <th scope="col">{t("team.level")}</th>
                    <th scope="col">{t("auth.email")}</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredMembers.map((member, index) => (
                    <tr key={member.id}>
                      <td>{index + 1}</td>
                      <td>
                        <span>{t(levelKey(Number(member.level)))}</span>
                        <span className="team-vip-tag">
                          VIP {Number(member.vipLevel ?? 0)}
                        </span>
                      </td>
                      <td dir="ltr">
                        <span className="team-member-email">
                          {member.email || member.username || "—"}
                        </span>
                        <UserRound aria-hidden="true" />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </main>
      <BottomNav />
    </div>
  );
}
