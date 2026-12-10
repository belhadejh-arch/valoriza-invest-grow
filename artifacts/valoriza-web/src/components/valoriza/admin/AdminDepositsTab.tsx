import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowDownLeft,
  CheckCircle2,
  XCircle,
  Clock,
  Copy,
  Search,
  ExternalLink,
  X,
  RefreshCw,
} from "lucide-react";
import { toast } from "sonner";
import {
  getAdminDeposits,
  getAdminDepositScreenshot,
  reviewDeposit,
} from "@/lib/valoriza-admin.functions";

export function AdminDepositsTab() {
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<"all" | "pending" | "approved" | "rejected">("pending");
  const [rejectModalOpen, setRejectModalOpen] = useState(false);
  const [selectedDepositId, setSelectedDepositId] = useState<string | null>(null);
  const [rejectNote, setRejectNote] = useState("");
  const [previewDepositId, setPreviewDepositId] = useState<string | null>(null);
  const fetchScreenshot = useServerFn(getAdminDepositScreenshot);

  const {
    data: deposits,
    isLoading,
    isFetching,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: ["admin-deposits"],
    queryFn: () => getAdminDeposits(),
    staleTime: 30_000,
    refetchInterval: 60_000,
    refetchIntervalInBackground: false,
    refetchOnMount: true,
    refetchOnWindowFocus: true,
  });
  const hasDepositData = Array.isArray(deposits);
  const depositList = hasDepositData ? deposits : [];

  const screenshotQuery = useQuery({
    queryKey: ["admin-deposit-screenshot", previewDepositId],
    queryFn: () => fetchScreenshot({ data: { depositId: previewDepositId! } }),
    enabled: Boolean(previewDepositId),
    staleTime: 60_000,
    gcTime: 60_000,
  });

  const reviewMutation = useMutation({
    mutationFn: reviewDeposit,
    onSuccess: (_, vars) => {
      toast.success(
        vars.action === "approve"
          ? "تمت الموافقة على الإيداع وإضافة الرصيد بنجاح 🎉"
          : "تم رفض طلب الإيداع بنجاح",
      );
      queryClient.invalidateQueries({ queryKey: ["admin-deposits"] });
      queryClient.invalidateQueries({ queryKey: ["admin-overview"] });
      queryClient.invalidateQueries({ queryKey: ["admin-users"] });
      setRejectModalOpen(false);
      setRejectNote("");
      setSelectedDepositId(null);
    },
    onError: (err: any) => toast.error(err.message),
  });

  const filteredDeposits = depositList.filter((d) => {
    if (filter === "all") return true;
    return d.status === filter;
  });

  const copyText = (text: string) => {
    navigator.clipboard.writeText(text);
    toast.success("تم النسخ للحافظة");
  };

  return (
    <div className="space-y-4">
      {/* Tabs bar */}
      <div className="flex items-center justify-between gap-2 overflow-x-auto pb-1">
        <div className="flex items-center gap-1.5">
          {(
            [
              { id: "pending", label: "بانتظار المراجعة" },
              { id: "approved", label: "المقبولة" },
              { id: "rejected", label: "المرفوضة" },
              { id: "all", label: "جميع الإيداعات" },
            ] as const
          ).map((tab) => {
            const count = depositList.filter((d) =>
              tab.id === "all" ? true : d.status === tab.id,
            ).length;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition-all ${
                  filter === tab.id
                    ? "brand-gradient text-primary-foreground shadow-glow"
                    : "bg-surface border border-border text-muted-foreground hover:text-foreground"
                }`}
              >
                <span>{tab.label}</span>
                <span className="rounded-full bg-black/30 px-1.5 py-0.2 text-[10px] font-extrabold">
                  {!hasDepositData && isLoading ? "—" : count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          <span className="hidden sm:inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2 py-1 text-[10px] font-bold text-emerald-400">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
            تحديث تلقائي (60ث)
          </span>
          <button
            type="button"
            onClick={() => refetch()}
            disabled={isFetching}
            className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground active:scale-95"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${isFetching ? "animate-spin text-cyan-glow" : ""}`}
            />
            <span>تحديث</span>
          </button>
        </div>
      </div>

      {isError && !hasDepositData ? (
        <div role="alert" className="surface-card rounded-2xl border border-danger/40 p-5 text-center">
          <p className="text-sm font-bold text-danger">تعذر تحميل طلبات الإيداع؛ لا يعني ذلك عدم وجود طلبات.</p>
          <p className="mt-2 text-xs text-muted-foreground">{error instanceof Error ? error.message : "أعد المحاولة."}</p>
          <button type="button" onClick={() => refetch()} className="mt-3 rounded-xl border border-border px-4 py-2 text-xs font-bold">
            إعادة المحاولة
          </button>
        </div>
      ) : isLoading && !hasDepositData ? (
        <div className="py-20 text-center text-xs text-muted-foreground">
          <RefreshCw className="mx-auto h-7 w-7 animate-spin text-cyan-glow mb-2" />
          جارٍ جلب سجل الإيداعات...
        </div>
      ) : filteredDeposits.length === 0 ? (
        <div className="surface-card rounded-2xl p-8 text-center text-xs text-muted-foreground">
          {isError
            ? "تعذر تحديث السجل، ولا يمكن تأكيد خلو هذا القسم من الطلبات حالياً."
            : "لا توجد طلبات إيداع في هذا القسم حالياً."}
        </div>
      ) : (
        <div className="space-y-3">
          {isError && (
            <div role="alert" className="rounded-xl border border-amber-400/40 bg-amber-400/10 p-3 text-xs font-bold text-amber-100">
              تعذر تحديث طلبات الإيداع. نعرض البيانات المحفوظة سابقاً؛ الخطأ لا يعني عدم وجود طلبات.
              <button type="button" onClick={() => void refetch()} className="ms-2 underline">
                إعادة المحاولة
              </button>
            </div>
          )}
          {filteredDeposits.map((dep) => (
            <div
              key={dep.id}
              className={`rounded-2xl border p-4 transition-all ${
                dep.status === "pending"
                  ? "border-amber-500/50 bg-surface/90 shadow-md"
                  : dep.status === "approved"
                    ? "border-emerald-500/30 bg-surface/50"
                    : "border-border/50 bg-surface/40 opacity-80"
              }`}
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-border/50 pb-2.5">
                <div className="flex items-center gap-2">
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 font-black">
                    <ArrowDownLeft className="h-5 w-5" />
                  </div>
                  <div>
                    <p className="text-xs font-extrabold text-foreground">{dep.username}</p>
                    <p className="text-[10px] text-muted-foreground">{dep.email}</p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <span className="rounded-lg bg-surface border border-border px-2 py-0.5 text-[10px] font-mono font-bold text-cyan-glow">
                    {dep.network}
                  </span>
                  <span className="text-base font-black text-emerald-400">
                    +${dep.amount.toFixed(2)}
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      dep.status === "pending"
                        ? "bg-amber-500/15 text-amber-300 border border-amber-500/30"
                        : dep.status === "approved"
                          ? "bg-emerald-500/15 text-emerald-400 border border-emerald-500/30"
                          : "bg-danger/15 text-danger border border-danger/30"
                    }`}
                  >
                    {dep.status === "pending"
                      ? "معلق"
                      : dep.status === "approved"
                        ? "مقبول ومضاف"
                        : "مرفوض"}
                  </span>
                </div>
              </div>

              {/* Deposit Details */}
              <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                {dep.txHash && (
                  <div className="flex items-center justify-between rounded-xl bg-navy-deep p-2 border border-border/80">
                    <span className="text-muted-foreground">معرّف التحويل (TXID):</span>
                    <button
                      type="button"
                      onClick={() => copyText(dep.txHash)}
                      className="flex items-center gap-1 font-mono text-cyan-glow hover:underline truncate max-w-[180px]"
                    >
                      <Copy className="h-3 w-3 shrink-0" />
                      <span className="truncate">{dep.txHash}</span>
                    </button>
                  </div>
                )}
                <div className="flex items-center justify-between rounded-xl bg-navy-deep p-2 border border-border/80">
                  <span className="text-muted-foreground">تاريخ الطلب:</span>
                  <span className="text-foreground">
                    {new Date(dep.createdAt).toLocaleString("ar-SA", {
                      month: "short",
                      day: "numeric",
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </span>
                </div>
              </div>

              {dep.hasProof && (
                <div className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-[#00d2ff]/30 bg-[#071730] p-2.5">
                  <div>
                    <p className="text-xs font-bold text-white">إثبات التحويل</p>
                    <p className="text-[10px] text-gray-400">يتم تحميل الصورة عند طلب معاينتها فقط</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPreviewDepositId(dep.id)}
                    className="flex shrink-0 items-center gap-1 rounded-lg border border-[#00d2ff]/30 bg-[#0c2850] px-2.5 py-1.5 text-xs font-bold text-[#00d2ff] transition-colors hover:bg-[#00d2ff] hover:text-[#071328]"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span>معاينة الصورة</span>
                  </button>
                </div>
              )}

              {dep.adminNote && (
                <p className="mt-2 text-[10px] text-muted-foreground bg-surface/80 p-2 rounded-lg border border-border/50">
                  ملاحظة الإدارة: {dep.adminNote}
                </p>
              )}

              {/* Action Buttons if Pending */}
              {dep.status === "pending" && (
                <div className="mt-3 pt-3 border-t border-border/50 flex items-center justify-end gap-2">
                  <button
                    type="button"
                    disabled={reviewMutation.isPending}
                    onClick={() => {
                      setSelectedDepositId(dep.id);
                      setRejectModalOpen(true);
                    }}
                    className="flex items-center gap-1 rounded-xl border border-danger/40 bg-danger/10 px-3 py-1.5 text-xs font-bold text-danger hover:bg-danger/20"
                  >
                    <XCircle className="h-4 w-4" />
                    رفض الطلب
                  </button>

                  <button
                    type="button"
                    disabled={reviewMutation.isPending}
                    onClick={() =>
                      reviewMutation.mutate({
                        depositId: dep.id,
                        action: "approve",
                        adminNote: "تم التحقق والموافقة على التحويل",
                      })
                    }
                    className="flex items-center gap-1 rounded-xl brand-gradient px-4 py-1.5 text-xs font-black text-primary-foreground shadow-glow hover:opacity-95 active:scale-95"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    موافقة وإيداع الرصيد
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Reject Modal */}
      {rejectModalOpen && selectedDepositId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 animate-in fade-in">
          <div className="w-full max-w-sm rounded-3xl border border-danger/40 bg-navy-deep p-5 shadow-2xl">
            <div className="flex items-center justify-between pb-3 border-b border-border/60">
              <h3 className="text-xs font-extrabold text-foreground">رفض طلب الإيداع</h3>
              <button
                type="button"
                onClick={() => setRejectModalOpen(false)}
                className="text-muted-foreground hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-3 space-y-3">
              <p className="text-[11px] text-muted-foreground">
                يرجى كتابة سبب الرفض لتوضيحه للمستخدم في الإشعار:
              </p>
              <textarea
                rows={3}
                placeholder="مثال: لم يتم استلام التحويل على عنوان المحفظة، أو تم إرسال TXID غير صحيح."
                value={rejectNote}
                onChange={(e) => setRejectNote(e.target.value)}
                className="w-full rounded-xl border border-border bg-surface p-2.5 text-xs text-foreground focus:border-danger focus:outline-none"
              />

              <button
                type="button"
                disabled={reviewMutation.isPending}
                onClick={() =>
                  reviewMutation.mutate({
                    depositId: selectedDepositId,
                    action: "reject",
                    adminNote: rejectNote || "بيانات التحويل غير متطابقة",
                  })
                }
                className="w-full rounded-xl bg-danger py-2.5 text-xs font-black text-white shadow-md hover:bg-danger/90 disabled:opacity-50"
              >
                {reviewMutation.isPending ? "جارٍ الرفض..." : "تأكيد الرفض"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Screenshot Preview Modal */}
      {previewDepositId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 backdrop-blur-md p-4 animate-in fade-in">
          <div className="relative max-w-2xl w-full max-h-[90vh] flex flex-col items-center bg-[#071730] border border-[#00d2ff]/40 rounded-3xl p-4 overflow-hidden">
            <div className="flex items-center justify-between w-full pb-3 border-b border-[#14325e]">
              <span className="text-sm font-bold text-white">معاينة لقطة شاشة التحويل</span>
              <button
                type="button"
                onClick={() => setPreviewDepositId(null)}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-[#0c2448] text-white hover:bg-red-600 transition-colors"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="p-3 w-full flex-1 flex items-center justify-center overflow-auto max-h-[75vh]">
              {screenshotQuery.isLoading ? (
                <RefreshCw className="h-7 w-7 animate-spin text-cyan-glow" aria-label="جارٍ تحميل الصورة" />
              ) : screenshotQuery.isError ? (
                <div role="alert" className="space-y-3 text-center text-xs text-red-200">
                  <p>تعذر تحميل إثبات الإيداع.</p>
                  <button type="button" onClick={() => void screenshotQuery.refetch()} className="underline">
                    إعادة المحاولة
                  </button>
                </div>
              ) : screenshotQuery.data?.screenshotUrl ? (
                <img
                  src={screenshotQuery.data.screenshotUrl}
                  alt="إثبات الإيداع"
                  className="max-w-full max-h-[72vh] object-contain rounded-xl border border-[#14325e]"
                  decoding="async"
                />
              ) : null}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
