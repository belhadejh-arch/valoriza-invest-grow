import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Check,
  Clock,
  Coins,
  Copy,
  Info,
  Lock,
  QrCode,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Vault,
  Wallet,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { backendRequest } from "@/lib/backend-client";
import { arabicFundLabel } from "@/lib/arabic-labels";
import { getInvestmentData, investInSavingsFund } from "@/lib/valoriza-pages.functions";

/* =========================================================================
   1. Deposit Modal (Matching PDF Page 6)
   ========================================================================= */

interface DepositModalProps {
  isOpen: boolean;
  onClose: () => void;
  addresses?: Record<string, string>;
}

export function DepositModal({ isOpen, onClose, addresses }: DepositModalProps) {
  const [network, setNetwork] = useState<"ERC20" | "BEP20" | "TRC20">("ERC20");
  const [amount, setAmount] = useState<string>("");
  const [copied, setCopied] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  if (!isOpen) return null;

  const defaultAddresses: Record<string, string> = {
    ERC20: "",
    BEP20: "",
    TRC20: "",
    ...addresses,
  };

  const currentAddress = defaultAddresses[network] || "";

  const handleCopy = () => {
    if (!currentAddress) return;
    navigator.clipboard.writeText(currentAddress);
    setCopied(true);
    toast.success("تم نسخ عنوان الإيداع بنجاح");
    setTimeout(() => setCopied(false), 2000);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentAddress) {
      toast.error("عنوان الإيداع غير متوفر لهذه الشبكة حالياً، يرجى التواصل مع الإدارة.");
      return;
    }
    const num = parseFloat(amount);
    if (isNaN(num) || num < 10) {
      toast.error("الحد الأدنى للإيداع هو 10 دولارات");
      return;
    }

    setSubmitting(true);
    try {
      const result = await backendRequest<{ ok: boolean; message?: string; reason?: string }>(
        "/api/app/deposit",
        {
          method: "POST",
          body: JSON.stringify({
            network: `USDT-${network}`,
            amount: num,
            screenshotUrl: "",
          }),
        },
      );
      if (!result.ok) throw new Error(result.message || result.reason || "تعذر تقديم طلب الإيداع");
      toast.success("تم تقديم طلب الإيداع بنجاح، سيتم التأكيد تلقائياً بعد الفحص");
      setAmount("");
      onClose();
    } catch {
      toast.error("حدث خطأ أثناء تقديم طلب الإيداع");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      id="deposit-modal-overlay"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-0 sm:p-4 animate-in fade-in"
      onClick={onClose}
    >
      <div
        id="deposit-modal-content"
        className="w-full max-w-md max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl border border-electric/40 bg-navy-deep p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        dir="rtl"
      >
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-border/50">
          <div className="flex items-center gap-2">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-surface border border-gold/40 text-gold">
              <ArrowDownLeft className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-extrabold text-foreground">الإيداع</h2>
              <p className="text-[11px] text-muted-foreground">شحن الرصيد عبر العملات الرقمية</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-full bg-surface text-muted-foreground hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Network Selector matching Page 6 */}
        <div className="mt-4 grid grid-cols-3 gap-2">
          {(["ERC20", "BEP20", "TRC20"] as const).map((net) => {
            const isSelected = network === net;
            return (
              <button
                key={net}
                id={`deposit-net-${net}`}
                type="button"
                onClick={() => setNetwork(net)}
                className={`relative flex flex-col items-center justify-center rounded-2xl border p-3 transition-all ${
                  isSelected
                    ? "border-cyan-glow bg-surface shadow-[0_0_12px_oklch(0.82_0.14_205/0.3)]"
                    : "border-border/60 bg-navy hover:bg-surface/50"
                }`}
              >
                {isSelected && (
                  <span className="absolute top-1.5 left-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-cyan-glow text-navy-deep">
                    <Check className="h-2.5 w-2.5 stroke-[3]" />
                  </span>
                )}
                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-emerald-500/20 text-emerald-400 border border-emerald-500/40 text-sm font-bold">
                  ₮
                </div>
                <span className="mt-1.5 text-xs font-bold text-foreground">USDT-{net}</span>
                <span className="text-[10px] text-muted-foreground">{net}</span>
              </button>
            );
          })}
        </div>

        {/* Deposit Address Box matching Page 6 */}
        <div className="mt-4 surface-card p-3.5 glow-border">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-foreground">عنوان الإيداع</span>
            <span className="text-[10px] text-cyan-glow font-semibold">شبكة {network}</span>
          </div>
          <div className="mt-2 flex items-center justify-between gap-2 rounded-xl bg-navy-deep border border-border/70 p-2.5">
            <code className="text-[11px] text-foreground font-mono truncate select-all" dir="ltr">
              {currentAddress || "عنوان الإيداع غير متوفر لهذه الشبكة حالياً، يرجى التواصل مع الإدارة."}
            </code>
            <button
              id="copy-deposit-addr-btn"
              type="button"
              onClick={handleCopy}
              className="flex shrink-0 items-center gap-1 rounded-lg brand-gradient px-2.5 py-1.5 text-[11px] font-bold text-primary-foreground shadow-glow"
            >
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copied ? "تم النسخ" : "نسخ العنوان"}</span>
            </button>
          </div>

          <div className="mt-2.5 flex items-center justify-center gap-1 text-[11px] text-cyan-glow">
            <QrCode className="h-4 w-4" />
            <span>يمكنك مسح رمز الاستجابة السريعة (QR) للإرسال بسهولة</span>
          </div>
        </div>

        {/* Amount Input Form */}
        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div>
            <label className="block text-xs font-bold text-foreground mb-1">المبلغ (USDT)</label>
            <div className="relative">
              <input
                id="deposit-amount-input"
                type="number"
                min="10"
                step="0.01"
                placeholder="أدخل المبلغ بالدولار"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                required
                className="w-full rounded-2xl border border-border bg-navy px-4 py-3 text-sm text-foreground placeholder:text-muted-foreground focus:border-cyan-glow focus:outline-none"
              />
              <span className="absolute left-4 top-1/2 -translate-y-1/2 text-xs font-extrabold text-gold">
                USDT
              </span>
            </div>
          </div>

          <button
            id="submit-deposit-btn"
            type="submit"
            disabled={submitting || !currentAddress}
            className="w-full rounded-2xl brand-gradient py-3.5 text-sm font-extrabold text-primary-foreground shadow-glow active:scale-[0.99] disabled:opacity-50"
          >
            {submitting ? "جاري التقديم..." : "تقديم طلب الإيداع ✈"}
          </button>
        </form>

        {/* Notes matching Page 6 */}
        <div className="mt-4 rounded-2xl border border-cyan-glow/30 bg-surface/70 p-3 text-xs leading-relaxed space-y-1.5">
          <div className="flex items-center gap-1.5 font-bold text-cyan-glow">
            <Info className="h-4 w-4 shrink-0" />
            <span>ملاحظات هامة:</span>
          </div>
          <p className="flex items-center gap-1 text-muted-foreground text-[11px]">
            <Check className="h-3.5 w-3.5 text-success shrink-0" />
            الإيداع يكون على مدار 24 ساعة.
          </p>
          <p className="flex items-center gap-1 text-muted-foreground text-[11px]">
            <Check className="h-3.5 w-3.5 text-success shrink-0" />
            الحد الأدنى للإيداع هو 10 دولارات.
          </p>
        </div>
      </div>
    </div>
  );
}

/* =========================================================================
   2. Withdrawal Modal (Matching PDF Page 7 & Page 8 Notes)
   ========================================================================= */

interface WithdrawalModalProps {
  isOpen: boolean;
  onClose: () => void;
  balance?: number;
  existingAddress?: { network: string; address: string; locked: boolean } | null;
  onSuccess?: () => void;
}

export function WithdrawalModal({
  isOpen,
  onClose,
  balance: initialBalance = 0,
  existingAddress,
  onSuccess,
}: WithdrawalModalProps) {
  const [network, setNetwork] = useState<"ERC20" | "BEP20" | "TRC20">("ERC20");
  const [addressInput, setAddressInput] = useState(existingAddress?.address || "");
  const [isLocked, setIsLocked] = useState(Boolean(existingAddress?.address));
  const [amount, setAmount] = useState<string>("");
  const [submitting, setSubmitting] = useState(false);
  const [binding, setBinding] = useState(false);
  const [balance, setBalance] = useState(initialBalance);
  const [minWithdrawal, setMinWithdrawal] = useState(6);
  const [feePercent, setFeePercent] = useState(10);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    backendRequest<{
      balance: number;
      boundAddress: { network: "ERC20" | "BEP20" | "TRC20"; address: string; locked: boolean } | null;
      settings?: { minWithdrawal?: number; feePercent?: number };
    }>("/api/app/withdrawal")
      .then((info) => {
        if (cancelled) return;
        setBalance(Number(info.balance) || 0);
        setMinWithdrawal(Math.max(6, Number(info.settings?.minWithdrawal) || 6));
        setFeePercent(Number(info.settings?.feePercent) || 0);
        if (info.boundAddress?.address) {
          setNetwork(info.boundAddress.network);
          setAddressInput(info.boundAddress.address);
          setIsLocked(info.boundAddress.locked);
        } else {
          setAddressInput("");
          setIsLocked(false);
        }
      })
      .catch(() => {
        if (!cancelled) toast.error("تعذر تحميل بيانات السحب من قاعدة البيانات.");
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const numAmount = parseFloat(amount) || 0;
  const feeAmount = (numAmount * feePercent) / 100;
  const netAmount = Math.max(0, numAmount - feeAmount);

  const handleBindAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!addressInput.trim() || addressInput.trim().length < 15) {
      toast.error("يرجى إدخال عنوان محفظة صحيح");
      return;
    }
    setBinding(true);
    try {
      const result = await backendRequest<{
        ok: boolean;
        message?: string;
        boundAddress?: { network: "ERC20" | "BEP20" | "TRC20"; address: string; locked: boolean };
      }>("/api/app/withdrawal/address", {
        method: "POST",
        body: JSON.stringify({ network, address: addressInput.trim() }),
      });
      if (!result.ok || !result.boundAddress) {
        toast.error(result.message || "تعذر حفظ عنوان السحب. حاول مرة أخرى.");
        return;
      }
      setNetwork(result.boundAddress.network);
      setAddressInput(result.boundAddress.address);
      setIsLocked(result.boundAddress.locked);
      toast.success("تم حفظ عنوان السحب في حسابك وقَفله.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "تعذر حفظ عنوان السحب.");
    } finally {
      setBinding(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isLocked) {
      toast.error("يرجى ربط عنوان السحب أولاً");
      return;
    }
    if (numAmount < minWithdrawal) {
      toast.error(`الحد الأدنى للسحب هو ${minWithdrawal} دولار`);
      return;
    }
    if (numAmount > balance) {
      toast.error("رصيدك المتاح غير كافٍ لإتمام السحب");
      return;
    }

    // Check withdrawal hours 09:00 - 16:00
    const now = new Date();
    const hours = now.getHours();
    // Allow demo submission with notice if outside window
    setSubmitting(true);
    try {
      const result = await backendRequest<{
        ok: boolean;
        netAmount?: number;
        message?: string;
        reason?: string;
      }>("/api/app/withdrawal", {
        method: "POST",
        body: JSON.stringify({
          amount: numAmount,
        }),
      });
      if (!result.ok) throw new Error(result.message || result.reason || "تعذر تقديم طلب السحب");
      const netReceived = result.netAmount ?? netAmount;
      toast.success(
        `تم تقديم طلب السحب بمبلغ $${netReceived.toFixed(2)} (بعد خصم الرسوم ${feePercent}%) بنجاح`,
      );
      setAmount("");
      onClose();
      onSuccess?.();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "تعذر تقديم طلب السحب حالياً");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      id="withdrawal-modal-overlay"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-0 sm:p-4 animate-in fade-in"
      onClick={onClose}
    >
      <div
        id="withdrawal-modal-content"
        className="w-full max-w-md max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl border border-electric/40 bg-navy-deep p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        dir="rtl"
      >
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-border/50">
          <div className="flex items-center gap-2">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-surface border border-electric/40 text-cyan-glow">
              <ArrowUpRight className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-extrabold text-foreground">السحب</h2>
              <p className="text-[11px] text-muted-foreground">
                الرصيد المتاح: <span className="text-gold font-bold">${balance.toFixed(2)}</span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-full bg-surface text-muted-foreground hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Network Selector matching Page 7 */}
        <div className="mt-4 grid grid-cols-3 gap-2">
          {(["ERC20", "BEP20", "TRC20"] as const).map((net) => {
            const isSelected = network === net;
            return (
              <button
                key={net}
                id={`withdraw-net-${net}`}
                type="button"
                onClick={() => setNetwork(net)}
                disabled={isLocked}
                className={`relative flex flex-col items-center justify-center rounded-2xl border p-3 transition-all ${
                  isSelected
                    ? "border-cyan-glow bg-surface shadow-[0_0_12px_oklch(0.82_0.14_205/0.3)]"
                    : "border-border/60 bg-navy hover:bg-surface/50"
                } disabled:cursor-not-allowed disabled:opacity-70`}
              >
                {isSelected && (
                  <span className="absolute top-1.5 left-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-cyan-glow text-navy-deep">
                    <Check className="h-2.5 w-2.5 stroke-[3]" />
                  </span>
                )}
                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-emerald-500/20 text-emerald-400 border border-emerald-500/40 text-sm font-bold">
                  ₮
                </div>
                <span className="mt-1.5 text-xs font-bold text-foreground">USDT-{net}</span>
                <span className="text-[10px] text-muted-foreground">({net})</span>
              </button>
            );
          })}
        </div>

        {/* Address Binding Box matching Page 7 & Page 8 Rule 1 */}
        <div className="mt-4 surface-card p-3.5 glow-border">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-foreground flex items-center gap-1">
              <Lock className="h-3.5 w-3.5 text-gold" />
              ربط العنوان
            </span>
            {isLocked && (
              <span className="rounded-full bg-success/20 border border-success/40 px-2 py-0.5 text-[10px] font-bold text-success">
                مقفل ومحمي
              </span>
            )}
          </div>
          <p className="mt-1 text-[11px] text-muted-foreground">
            قم بإدخال عنوان محفظتك واضغط على زر (ربط) لحفظه في حسابك.
          </p>

          <div className="mt-2.5 flex items-center gap-2">
            <input
              id="withdraw-address-input"
              type="text"
              placeholder="أدخل عنوان المحفظة (بداية بـ 0x أو T)"
              value={addressInput}
              onChange={(e) => setAddressInput(e.target.value)}
              disabled={isLocked}
              dir="ltr"
              className="w-full rounded-xl border border-border bg-navy px-3 py-2 text-xs font-mono text-foreground placeholder:text-muted-foreground focus:border-cyan-glow focus:outline-none disabled:opacity-75"
            />
            {!isLocked ? (
              <button
                id="bind-address-btn"
                type="button"
                onClick={handleBindAddress}
                disabled={binding}
                className="shrink-0 rounded-xl brand-gradient px-3 py-2 text-xs font-bold text-primary-foreground shadow-glow disabled:opacity-60"
              >
                {binding ? "جارٍ الحفظ..." : "ربط 🔗"}
              </button>
            ) : (
              <span className="shrink-0 flex items-center justify-center h-8 w-8 rounded-xl bg-success/20 text-success">
                <Check className="h-4 w-4" />
              </span>
            )}
          </div>

          <p className="mt-2 text-[10px] text-cyan-glow/80">
            * سيتم حفظ العنوان بعد الربط ولا يمكن تغييره إلا بطلب من الإدارة (حسب قواعد الأمان).
          </p>
        </div>

        {/* Amount Input Form matching Page 7 */}
        <form onSubmit={handleSubmit} className="mt-4 space-y-3">
          <div>
            <label className="block text-xs font-bold text-foreground mb-1">المبلغ (USDT)</label>
            <div className="relative">
              <input
                id="withdraw-amount-input"
                type="number"
                min={minWithdrawal}
                max={balance}
                step="0.01"
                placeholder="أدخل مبلغ السحب"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                required
                className="w-full rounded-2xl border border-border bg-navy px-4 py-3 text-sm text-foreground placeholder:text-muted-foreground focus:border-cyan-glow focus:outline-none"
              />
              <span className="absolute left-4 top-1/2 -translate-y-1/2 text-xs font-extrabold text-gold">
                USDT
              </span>
            </div>
          </div>

          {/* Breakdown fee calculation */}
          {numAmount > 0 && (
            <div className="rounded-xl border border-border/60 bg-surface/50 p-2.5 text-xs space-y-1">
              <div className="flex justify-between text-muted-foreground">
                <span>المبلغ المطلوب:</span>
                <span>${numAmount.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-danger">
                <span>رسوم السحب (10%):</span>
                <span>-${feeAmount.toFixed(2)}</span>
              </div>
              <div className="flex justify-between font-bold text-success border-t border-border/40 pt-1">
                <span>صافي المبلغ المستلم:</span>
                <span>${netAmount.toFixed(2)} USDT</span>
              </div>
            </div>
          )}

          <button
            id="submit-withdraw-btn"
            type="submit"
              disabled={submitting || !isLocked || numAmount <= 0 || numAmount > balance}
            className="w-full rounded-2xl brand-gradient py-3.5 text-sm font-extrabold text-primary-foreground shadow-glow active:scale-[0.99] disabled:opacity-50"
          >
            {submitting ? "جاري التقديم..." : "تقديم طلب السحب ✈"}
          </button>
        </form>

        {/* Notes matching Page 7 */}
        <div className="mt-4 rounded-2xl border border-cyan-glow/30 bg-surface/70 p-3 text-xs leading-relaxed space-y-1.5">
          <div className="flex items-center gap-1.5 font-bold text-cyan-glow">
            <Info className="h-4 w-4 shrink-0" />
            <span>ملاحظات هامة:</span>
          </div>
          <p className="flex items-center gap-1 text-muted-foreground text-[11px]">
            <Check className="h-3.5 w-3.5 text-success shrink-0" />
            الحد الأدنى للسحب هو {minWithdrawal} دولارات.
          </p>
          <p className="flex items-center gap-1 text-muted-foreground text-[11px]">
            <Clock className="h-3.5 w-3.5 text-gold shrink-0" />
            وقت السحب من الساعة 09:00 صباحاً إلى غاية 04:00 مساءً.
          </p>
          <p className="flex items-center gap-1 text-muted-foreground text-[11px]">
            <Coins className="h-3.5 w-3.5 text-cyan-glow shrink-0" />
            رسوم السحب هي {feePercent}%.
          </p>
        </div>
      </div>
    </div>
  );
}

/* =========================================================================
   3. Savings Fund Quick Modal (Matching PDF Page 3)
   ========================================================================= */

type SavingsFundRecord = {
  id: string;
  code?: string;
  name_ar?: string;
  name_en?: string;
  tagline_ar?: string | null;
  duration_days?: number | string;
  profit_percent?: number | string;
  min_amount?: number | string;
};

type SavingsInvestmentRecord = {
  id: string;
  code?: string;
  name_ar?: string;
  amount?: number | string;
  expected_profit?: number | string;
  status?: string;
  matures_at?: string | Date;
  settled_at?: string | Date | null;
};

type SavingsData = {
  funds?: SavingsFundRecord[];
  investments?: SavingsInvestmentRecord[];
  walletBalance?: number | string;
  wallet?: { balance?: number | string } | null;
};

type SavingsFund = {
  id: string;
  code: string;
  nameAr: string;
  nameEn: string;
  taglineAr: string;
  durationDays: number;
  profitPercent: number;
  minAmount: number;
};

const savingsMoney = (value: number) => {
  const rounded = Number(value.toFixed(4));
  const trimmed = rounded.toFixed(4).replace(/0+$/, "").replace(/\.$/, "");
  const decimals = trimmed.split(".")[1] ?? "";
  return `$${decimals.length < 2 ? rounded.toFixed(2) : trimmed}`;
};

export function SavingsFundModal({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  const queryClient = useQueryClient();
  const fetchInvestmentData = useServerFn(getInvestmentData);
  const investInFund = useServerFn(investInSavingsFund);
  const [selectedFundId, setSelectedFundId] = useState<string | null>(null);
  const [investAmount, setInvestAmount] = useState("5");

  const {
    data,
    isLoading,
    isError,
    refetch,
  } = useQuery<SavingsData>({
    queryKey: ["investment"],
    queryFn: async () => (await fetchInvestmentData()) as SavingsData,
    enabled: isOpen,
    staleTime: 30_000,
    retry: 2,
  });

  const funds: SavingsFund[] = (data?.funds ?? []).map((fund) => ({
    id: fund.id,
    code: fund.code || "FUND",
    nameAr: arabicFundLabel(
      fund.name_ar || (fund.code ? `صندوق ${fund.code}` : "صندوق التوفير"),
    ),
    nameEn: fund.name_en || fund.code || "Savings fund",
    taglineAr: fund.tagline_ar || "فرصة ادخارية بعائد ومدة محددين",
    durationDays: Number(fund.duration_days ?? 0),
    profitPercent: Number(fund.profit_percent ?? 0),
    minAmount: Number(fund.min_amount ?? 5),
  }));
  const investments = data?.investments ?? [];
  const balance = Number(data?.walletBalance ?? data?.wallet?.balance ?? 0);
  const selectedFund = funds.find((fund) => fund.id === selectedFundId) ?? null;
  const amountValue = Number(investAmount) || 0;
  const expectedProfit =
    selectedFund && amountValue > 0
      ? Math.round(((amountValue * selectedFund.profitPercent) / 100) * 10000) / 10000
      : 0;

  const investmentMutation = useMutation({
    mutationFn: (values: { fundId: string; amount: number }) =>
      investInFund({ data: values }),
    onSuccess: async (result: any, values) => {
      if (!result?.ok) {
        if (result?.reason === "INSUFFICIENT_BALANCE") {
          toast.error("رصيدك المتاح غير كافٍ لإتمام الاستثمار");
        } else if (result?.reason === "BELOW_MIN_INVESTMENT") {
          toast.error("المبلغ أقل من الحد الأدنى لهذا الصندوق");
        } else {
          toast.error("تعذر إتمام الاستثمار في هذا الصندوق");
        }
        return;
      }

      const fundName = funds.find((fund) => fund.id === values.fundId)?.nameAr ?? "الصندوق";
      const profit = Number(result.expectedProfit ?? 0);
      toast.success(
        `تم الاستثمار في ${fundName}. الربح المتوقع ${savingsMoney(profit)}، والإجمالي عند الاستحقاق ${savingsMoney(values.amount + profit)}.`,
      );
      setSelectedFundId(null);
      setInvestAmount("5");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["investment"] }),
        queryClient.invalidateQueries({ queryKey: ["home"] }),
        queryClient.invalidateQueries({ queryKey: ["account"] }),
        queryClient.invalidateQueries({ queryKey: ["financial-records"] }),
      ]);
    },
    onError: (error) => {
      const message = error instanceof Error ? error.message : String(error);
      toast.error(
        message.includes("INSUFFICIENT_BALANCE")
          ? "رصيدك المتاح غير كافٍ لإتمام الاستثمار"
          : "تعذر الاتصال بالخادم لإتمام الاستثمار",
      );
    },
  });

  const handleInvest = (event: React.FormEvent, fund: SavingsFund) => {
    event.preventDefault();
    if (!Number.isFinite(amountValue) || amountValue < fund.minAmount) {
      toast.error(`الحد الأدنى للاستثمار هو ${savingsMoney(fund.minAmount)}`);
      return;
    }
    if (amountValue > balance) {
      toast.error("رصيدك المتاح أقل من المبلغ المطلوب");
      return;
    }
    investmentMutation.mutate({ fundId: fund.id, amount: amountValue });
  };

  if (!isOpen) return null;

  return (
    <div
      id="savings-fund-modal-overlay"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-0 sm:p-4 animate-in fade-in"
      onClick={onClose}
    >
      <div
        id="savings-fund-modal-content"
        className="w-full max-w-lg max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl border border-electric/40 bg-navy-deep p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        dir="rtl"
      >
        <div className="flex items-center justify-between pb-3 border-b border-border/50">
          <div className="flex items-center gap-2">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-surface border border-cyan-glow/40 text-cyan-glow">
              <Vault className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-extrabold text-foreground">صندوق التوفير</h2>
              <p className="text-[11px] text-muted-foreground">استثمر اليوم .. لمستقبل أفضل</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-full bg-surface text-muted-foreground hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 surface-card glow-border p-4 text-center">
          <h3 className="text-xl font-extrabold text-gold-gradient">صندوق التوفير</h3>
          <p className="mt-1 text-xs font-bold text-muted-foreground">الرصيد المتاح للاستثمار</p>
          <p className="mt-1 text-lg font-black text-gold">{savingsMoney(balance)}</p>
        </div>

        <div className="mt-4 space-y-3">
          {isLoading ? (
            <div className="surface-card rounded-2xl p-5 text-center text-sm font-bold text-muted-foreground">
              جارٍ تحميل الصناديق والرصيد...
            </div>
          ) : isError ? (
            <div className="surface-card rounded-2xl p-5 text-center">
              <p className="text-sm font-bold text-destructive">تعذر تحميل صناديق التوفير من الخادم.</p>
              <button
                type="button"
                onClick={() => void refetch()}
                className="mt-3 rounded-xl border border-cyan-glow/40 px-4 py-2 text-xs font-bold text-cyan-glow"
              >
                إعادة المحاولة
              </button>
            </div>
          ) : funds.length === 0 ? (
            <div className="surface-card rounded-2xl p-5 text-center text-sm font-bold text-muted-foreground">
              لا توجد صناديق توفير متاحة حالياً.
            </div>
          ) : (
            funds.map((fund) => {
              const isSelected = selectedFundId === fund.id;
              return (
                <div key={fund.id} className="surface-card glow-border overflow-hidden">
                  <div className="flex flex-col gap-3 p-3.5 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-primary/40 bg-surface text-xs font-bold text-cyan-glow">
                        {fund.code}
                      </div>
                      <div className="min-w-0">
                        <h4 className="text-sm font-extrabold text-foreground">{fund.nameAr}</h4>
                        <p className="text-[11px] text-muted-foreground">
                          {fund.taglineAr}
                        </p>
                        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
                          <span className="flex items-center gap-1 text-cyan-glow">
                            <Clock className="h-3.5 w-3.5" />
                            مدة الصندوق: <b>{fund.durationDays} أيام</b>
                          </span>
                          <span className="flex items-center gap-1 font-bold text-success">
                            <TrendingUp className="h-3.5 w-3.5" />
                            نسبة الأرباح: {fund.profitPercent}%
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 sm:shrink-0">
                      <span className="flex-1 rounded-xl border border-border/60 bg-surface/70 px-3 py-2 text-center text-[11px] text-muted-foreground sm:flex-none">
                        الحد الأدنى: <b className="text-foreground">{savingsMoney(fund.minAmount)}</b>
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedFundId(isSelected ? null : fund.id);
                          setInvestAmount(String(fund.minAmount));
                        }}
                        className="shrink-0 rounded-xl gold-gradient px-4 py-2 text-xs font-extrabold text-navy-deep shadow-gold-glow hover:brightness-110 transition-all"
                      >
                        {isSelected ? "إلغاء" : "استثمر الآن"}
                      </button>
                    </div>
                  </div>

                  {isSelected && (
                    <form
                      onSubmit={(event) => handleInvest(event, fund)}
                      className="space-y-3 border-t border-border/50 bg-surface/40 p-3.5 text-start"
                    >
                      <label className="block text-xs font-bold text-foreground" htmlFor={`savings-amount-${fund.id}`}>
                        مبلغ الاستثمار
                      </label>
                      <div className="flex items-center gap-2">
                        <input
                          id={`savings-amount-${fund.id}`}
                          type="number"
                          min={fund.minAmount}
                          max={balance}
                          step="0.01"
                          inputMode="decimal"
                          value={investAmount}
                          onChange={(event) => setInvestAmount(event.target.value)}
                          className="min-w-0 flex-1 rounded-xl border border-border bg-navy-deep px-3 py-2.5 text-sm font-bold text-foreground focus:border-cyan-glow focus:outline-none"
                          required
                        />
                        <span className="text-xs font-bold text-gold">USDT</span>
                      </div>
                      <p className="text-[11px] leading-relaxed text-muted-foreground">
                        الربح المتوقع: <b className="text-success">+{savingsMoney(expectedProfit)}</b>
                        {" · "}المبلغ الذي يعود عند الاستحقاق:{" "}
                        <b className="text-gold">
                          {savingsMoney(amountValue + expectedProfit)}
                        </b>
                      </p>
                      <p className="text-[10px] leading-relaxed text-muted-foreground">
                        النسبة إجمالية لمدة الصندوق. عند انتهاء المدة، يعود رأس المال مع الربح إلى محفظتك.
                      </p>
                      <button
                        type="submit"
                        disabled={
                          investmentMutation.isPending ||
                          amountValue < fund.minAmount ||
                          amountValue > balance
                        }
                        className="w-full rounded-xl brand-gradient py-2.5 text-xs font-black text-primary-foreground shadow-glow disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {investmentMutation.isPending ? "جارٍ تأكيد الاستثمار..." : "تأكيد الاستثمار"}
                      </button>
                    </form>
                  )}
                </div>
              );
            })
          )}
        </div>

        <div className="mt-4 rounded-2xl border border-gold/40 bg-gold/10 p-3 text-center text-xs font-bold text-gold flex items-center justify-center gap-1.5">
          <Sparkles className="h-4 w-4" />
          <span>الحد الأدنى للاستثمار هو 5 دولارات. عائد الصندوق يُصرف بعد انتهاء مدته.</span>
        </div>

        {!isLoading && !isError && investments.length > 0 && (
          <section className="mt-5 space-y-2">
            <h3 className="text-sm font-extrabold text-foreground">استثماراتي في صناديق التوفير</h3>
            {investments.slice(0, 5).map((investment) => {
              const principal = Number(investment.amount ?? 0);
              const profit = Number(investment.expected_profit ?? 0);
              const maturity = investment.matures_at ? new Date(investment.matures_at) : null;
              const statusLabel =
                investment.status === "completed"
                  ? "مكتمل — تمت إعادة رأس المال والربح"
                  : investment.status === "cancelled"
                    ? "ملغى"
                    : "قيد الاستثمار";
              return (
                <div key={investment.id} className="surface-card rounded-2xl p-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-foreground">
                      {investment.name_ar || investment.code || "صندوق التوفير"}
                    </span>
                    <span className="font-bold text-cyan-glow">{statusLabel}</span>
                  </div>
                  <div className="mt-2 flex flex-wrap justify-between gap-2 text-muted-foreground">
                    <span>رأس المال: {savingsMoney(principal)}</span>
                    <span className="text-success">الربح المتوقع: +{savingsMoney(profit)}</span>
                  </div>
                  {maturity && !Number.isNaN(maturity.getTime()) && (
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      تاريخ الاستحقاق: {maturity.toLocaleDateString("ar")}
                    </p>
                  )}
                </div>
              );
            })}
          </section>
        )}
      </div>
    </div>
  );
}
