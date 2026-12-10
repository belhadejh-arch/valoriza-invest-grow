import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Plus,
  Edit2,
  X,
  RefreshCw,
  Video,
  Clock,
  Power,
} from "lucide-react";
import { toast } from "sonner";
import {
  getAdminTasks,
  saveAdminTask,
  getAdminSettings,
  saveAdminSettings,
} from "@/lib/valoriza-admin.functions";

function getYouTubeId(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const input = value.trim();
  if (/^[\w-]{11}$/.test(input)) return input;
  try {
    const url = new URL(input);
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    if (host === "youtu.be") {
      const id = url.pathname.split("/").filter(Boolean)[0];
      return id && /^[\w-]{11}$/.test(id) ? id : null;
    }
    if (["youtube.com", "m.youtube.com", "youtube-nocookie.com"].includes(host)) {
      const pathId = url.pathname.match(/^\/(?:embed|shorts|live)\/([\w-]{11})/i)?.[1];
      const id = url.searchParams.get("v") ?? pathId;
      return id && /^[\w-]{11}$/.test(id) ? id : null;
    }
  } catch {
    return null;
  }
  return null;
}

export function AdminTasksTab() {
  const queryClient = useQueryClient();
  const [modalOpen, setModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<any | null>(null);

  const { data: settings = {}, refetch: refetchSettings } = useQuery({
    queryKey: ["admin-settings"],
    queryFn: () => getAdminSettings(),
  });

  const toggleGlobalTasks = useMutation({
    mutationFn: (newVal: boolean) =>
      saveAdminSettings({ tasks_enabled: newVal ? "true" : "false" }),
    onSuccess: (_, newVal) => {
      toast.success(
        newVal
          ? "تم تفعيل المهام اليومية لجميع المستخدمين بنجاح ✅"
          : "تم إيقاف وتعطيل المهام اليومية ⛔ (ستظهر رسالة: لا توجد مهام اليوم)",
      );
      queryClient.invalidateQueries({ queryKey: ["admin-settings"] });
      queryClient.invalidateQueries({ queryKey: ["tasks-data"] });
      queryClient.invalidateQueries({ queryKey: ["tasks"] });
    },
    onError: (err: any) => toast.error(err.message),
  });

  const isGlobalTasksEnabled = settings["tasks_enabled"] !== "false";

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [videoUrl, setVideoUrl] = useState("");
  const [durationSeconds, setDurationSeconds] = useState(10);
  const [taskNumber, setTaskNumber] = useState(1);
  const [isActive, setIsActive] = useState(true);

  const {
    data: tasks = [],
    isLoading,
    refetch,
  } = useQuery({
    queryKey: ["admin-tasks"],
    queryFn: () => getAdminTasks(),
  });

  const saveMutation = useMutation({
    mutationFn: saveAdminTask,
    onSuccess: () => {
      toast.success("تم حفظ المهمة بنجاح");
      queryClient.invalidateQueries({ queryKey: ["admin-tasks"] });
      queryClient.invalidateQueries({ queryKey: ["tasks-data"] });
      setModalOpen(false);
      resetForm();
    },
    onError: (err: any) => toast.error(err.message),
  });

  const resetForm = () => {
    setEditingTask(null);
    setTitle("");
    setDescription("");
    setVideoUrl("");
    setDurationSeconds(10);
    setTaskNumber(
      Math.max(0, ...tasks.map((task: any) => Number(task.task_number) || 0)) + 1,
    );
    setIsActive(true);
  };

  const handleOpenEdit = (task: any) => {
    setEditingTask(task);
    setTitle(task.title);
    setDescription(task.description);
    setVideoUrl(
      task.video_url ||
        (task.youtube_id ? `https://www.youtube.com/watch?v=${task.youtube_id}` : ""),
    );
    setDurationSeconds(Number(task.duration_seconds) || 10);
    setTaskNumber(task.task_number);
    setIsActive(task.is_active);
    setModalOpen(true);
  };

  const handleOpenCreate = () => {
    resetForm();
    setModalOpen(true);
  };

  return (
    <div className="space-y-4">
      {/* Global Tasks Control Switch */}
      <div
        className={`rounded-2xl border p-4 transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
          isGlobalTasksEnabled
            ? "border-emerald-500/40 bg-emerald-500/10"
            : "border-danger/40 bg-danger/10"
        }`}
      >
        <div className="flex items-center gap-3">
          <div
            className={`p-2.5 rounded-xl ${isGlobalTasksEnabled ? "bg-emerald-500/20 text-emerald-400" : "bg-danger/20 text-danger"}`}
          >
            <Power className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-xs font-black text-foreground flex items-center gap-2">
              <span>مفتاح المهام اليومية العام (لجميع المستخدمين):</span>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                  isGlobalTasksEnabled
                    ? "bg-emerald-500/20 text-emerald-400 border border-emerald-500/30"
                    : "bg-danger/20 text-danger border border-danger/30"
                }`}
              >
                {isGlobalTasksEnabled ? "مفعّل (ON) 🟢" : "معطّل ومخفي (OFF) 🔴"}
              </span>
            </h3>
            <p className="text-[11px] text-muted-foreground mt-0.5">
              {isGlobalTasksEnabled
                ? "المهام اليومية ظاهرة وتعمل لجميع المستخدمين حسب خططهم."
                : "المهام مخفية حالياً، وتظهر للمستخدم رسالة: 'لا توجد مهام اليوم'."}
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={toggleGlobalTasks.isPending}
          onClick={() => toggleGlobalTasks.mutate(!isGlobalTasksEnabled)}
          className={`flex items-center justify-center gap-2 rounded-xl px-4 py-2 text-xs font-black transition-all active:scale-95 disabled:opacity-50 ${
            isGlobalTasksEnabled
              ? "bg-danger text-white hover:bg-danger/90 shadow-md"
              : "bg-emerald-500 text-white hover:bg-emerald-600 shadow-md"
          }`}
        >
          <Power className="h-4 w-4" />
          <span>
            {isGlobalTasksEnabled ? "تعطيل المهام العامة (OFF)" : "تفعيل المهام العامة (ON)"}
          </span>
        </button>
      </div>

      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xs font-extrabold text-foreground">إدارة مهام المشاهدة والعمولات</h2>
          <p className="text-[10px] text-muted-foreground">
            إضافة فيديوهات جديدة، تعديل مدة المشاهدة، وتعيين متطلبات العضوية المميزة.
          </p>
        </div>
        <button
          type="button"
          onClick={handleOpenCreate}
          className="flex items-center gap-1.5 rounded-xl brand-gradient px-3 py-1.5 text-xs font-black text-primary-foreground shadow-glow"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>إضافة مهمة فيديو</span>
        </button>
      </div>

      {isLoading ? (
        <div className="py-20 text-center text-xs text-muted-foreground">
          <RefreshCw className="mx-auto h-7 w-7 animate-spin text-cyan-glow mb-2" />
          جارٍ جلب المهام...
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
          {tasks.map((task: any) => (
            <div
              key={task.id}
              className={`rounded-2xl border overflow-hidden transition-all ${
                task.is_active
                  ? "border-border/80 bg-surface/80 shadow-md"
                  : "border-border/40 bg-surface/30 opacity-70"
              }`}
            >
              <div className="relative h-32 w-full bg-navy-deep">
                {getYouTubeId(task.youtube_id || task.video_url) ? (
                  <img
                    src={`https://img.youtube.com/vi/${getYouTubeId(task.youtube_id || task.video_url)}/hqdefault.jpg`}
                    alt={task.title}
                    className="h-full w-full object-cover"
                    loading="lazy"
                    decoding="async"
                  />
                ) : (
                  <div className="grid h-full place-items-center text-muted-foreground">
                    <Video className="h-8 w-8" aria-hidden="true" />
                  </div>
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-black/40" />

                <span className="absolute top-2 right-2 rounded-full bg-black/70 px-2 py-0.5 text-[9px] font-bold text-white border border-white/20">
                  مهمة {task.task_number}
                </span>

                <div className="absolute bottom-2 inset-x-2 flex items-center justify-between text-[10px] text-white">
                  <span className="flex items-center gap-1">
                    <Clock className="h-3 w-3 text-cyan-glow" />
                    {task.duration_seconds} ثوانٍ
                  </span>
                  <span className="rounded-full bg-black/70 px-2 py-0.5 font-bold">
                    {task.is_active ? "نشطة" : "معطلة"}
                  </span>
                </div>
              </div>

              <div className="p-3">
                <h3 className="text-xs font-black text-foreground truncate">{task.title}</h3>
                <p className="mt-1 text-[10px] text-muted-foreground line-clamp-2 leading-relaxed">
                  {task.description}
                </p>

                <div className="mt-3 pt-2.5 border-t border-border/60 flex items-center justify-between">
                  <span className="text-[10px] font-bold text-muted-foreground">مهمة فيديو</span>

                  <button
                    type="button"
                    onClick={() => handleOpenEdit(task)}
                    className="flex items-center gap-1 rounded-lg bg-surface border border-border px-2.5 py-1 text-[10px] font-bold text-foreground hover:text-cyan-glow hover:border-cyan-glow"
                  >
                    <Edit2 className="h-3 w-3" />
                    تعديل
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Edit / Add Task Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 animate-in fade-in">
          <div className="w-full max-w-md rounded-3xl border border-cyan-glow/40 bg-navy-deep p-5 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-border/60">
              <h3 className="text-xs font-extrabold text-foreground">
                {editingTask ? `تعديل مهمة: ${editingTask.title}` : "إضافة مهمة فيديو جديدة"}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="text-muted-foreground hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-3 space-y-3">
              <div>
                <label className="text-[10px] text-muted-foreground font-bold">عنوان المهمة</label>
                <input
                  type="text"
                  value={title}
                  placeholder="مثال: اكتشف أجمل الوجهات السياحية"
                  onChange={(e) => setTitle(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-border bg-surface px-3 py-2 text-xs text-foreground focus:border-cyan-glow focus:outline-none"
                />
              </div>

              <div>
                <label className="text-[10px] text-muted-foreground font-bold">الوصف</label>
                <input
                  type="text"
                  value={description}
                  placeholder="شاهد مقطعاً تعريفياً عن استثمارات السياحة والخدمات الفندقية."
                  onChange={(e) => setDescription(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-border bg-surface px-3 py-2 text-xs text-foreground focus:border-cyan-glow focus:outline-none"
                />
              </div>

              <div>
                <label className="text-[10px] text-muted-foreground font-bold">
                  رابط فيديو YouTube
                </label>
                <input
                  type="url"
                  value={videoUrl}
                  onChange={(e) => setVideoUrl(e.target.value)}
                  placeholder="https://www.youtube.com/watch?v=xxxxxxxxxxx"
                  required
                  className="mt-1 w-full rounded-xl border border-border bg-surface px-3 py-2 text-xs text-foreground focus:border-cyan-glow focus:outline-none font-mono text-[11px]"
                />
                {videoUrl && !getYouTubeId(videoUrl) && (
                  <p role="alert" className="mt-1 text-[10px] font-bold text-danger">
                    أدخل رابط YouTube صالحاً أو معرّف فيديو صحيحاً.
                  </p>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[10px] text-muted-foreground font-bold">رقم المهمة</label>
                  <input
                    type="number"
                    min="1"
                    value={taskNumber}
                    onChange={(e) => setTaskNumber(Number(e.target.value))}
                    className="mt-1 w-full rounded-xl border border-border bg-surface px-3 py-2 text-xs text-foreground focus:border-cyan-glow focus:outline-none"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-muted-foreground font-bold">
                    المدة (ثوانٍ)
                  </label>
                  <input
                    type="number"
                    min="5"
                    value={durationSeconds}
                    onChange={(e) => setDurationSeconds(Number(e.target.value))}
                    className="mt-1 w-full rounded-xl border border-border bg-surface px-3 py-2 text-xs text-foreground focus:border-cyan-glow focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex items-center gap-2 pt-2">
                <input
                  type="checkbox"
                  id="task-is-active"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                  className="h-4 w-4 rounded border-border text-cyan-glow focus:ring-0"
                />
                <label htmlFor="task-is-active" className="text-xs font-bold text-foreground">
                  تفعيل المهمة للمستخدمين
                </label>
              </div>

              <button
                type="button"
                disabled={
                  !title.trim() ||
                  !getYouTubeId(videoUrl) ||
                  taskNumber < 1 ||
                  durationSeconds < 5 ||
                  saveMutation.isPending
                }
                onClick={() =>
                  saveMutation.mutate({
                    id: editingTask?.id,
                    title: title.trim(),
                    description: description.trim(),
                    youtubeId: getYouTubeId(videoUrl),
                    durationSeconds,
                    taskNumber,
                    isActive,
                  })
                }
                className="w-full mt-3 rounded-xl brand-gradient py-2.5 text-xs font-black text-primary-foreground shadow-glow disabled:opacity-50"
              >
                {saveMutation.isPending ? "جارٍ الحفظ..." : "حفظ المهمة"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
