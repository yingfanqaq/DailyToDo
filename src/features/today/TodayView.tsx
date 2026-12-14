import { useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  BookOpen,
  CalendarPlus,
  CheckCircle2,
  EyeOff,
  FileCode2,
  LayoutGrid,
  Plus,
  Sparkles,
  Star,
  Umbrella
} from "lucide-react";
import { dataClient } from "../../api/tauriTransport";
import { EmptyPaper, MarkdownView, PaperCard, SectionDot, StampBadge } from "../../components/PaperUI";
import { useAppStore } from "../../stores/useAppStore";
import type { FeelingType } from "../../types";
import {
  addDaysYmd,
  FEELING_META,
  formatFriendlyDate,
  formatMinutes,
  groupTasksBySection
} from "../../utils/format";
import { AiDisruptionModal } from "./AiDisruptionModal";
import { MarkdownPlanPanel } from "./MarkdownPlanPanel";
import { TaskRowCard } from "./TaskRowCard";

interface TodayViewProps {
  mdModeToggleSignal: number;
}

export function TodayView({ mdModeToggleSignal }: TodayViewProps) {
  const {
    dayBundle,
    todayDate,
    ebbinghaus,
    refreshDay,
    refreshNotesAndReview,
    setActiveTab,
    setPlanDate,
    pushToast
  } = useAppStore();

  const [viewMode, setViewMode] = useState<"sections" | "core" | "markdown">("sections");
  const [showDisruption, setShowDisruption] = useState(false);
  const [quickAddSection, setQuickAddSection] = useState<string | null>(null);
  const [quickAddTitle, setQuickAddTitle] = useState("");
  const [quickAddCore, setQuickAddCore] = useState(false);

  const [journalDraft, setJournalDraft] = useState("");
  const [journalLoadedDate, setJournalLoadedDate] = useState("");
  const [journalDraftingAi, setJournalDraftingAi] = useState(false);
  const [savingJournal, setSavingJournal] = useState(false);

  useEffect(() => {
    if (mdModeToggleSignal > 0) {
      setViewMode((prev) => (prev === "markdown" ? "sections" : "markdown"));
    }
  }, [mdModeToggleSignal]);

  useEffect(() => {
    if (!todayDate || journalLoadedDate === todayDate) return;
    void dataClient
      .getDailyJournal(todayDate)
      .then((j) => {
        setJournalDraft(j?.contentMd ?? "");
        setJournalLoadedDate(todayDate);
      })
      .catch(() => undefined);
  }, [todayDate, journalLoadedDate]);

  const activeTasks = useMemo(
    () => (dayBundle?.tasks ?? []).filter((t) => t.status === "pending" || t.status === "done"),
    [dayBundle]
  );
  const coreTasks = useMemo(() => activeTasks.filter((t) => t.tier === "core"), [activeTasks]);
  const coreDone = useMemo(() => coreTasks.filter((t) => t.status === "done").length, [coreTasks]);
  const totalDone = useMemo(() => activeTasks.filter((t) => t.status === "done").length, [activeTasks]);
  const totalMins = useMemo(() => activeTasks.reduce((s, t) => s + t.estMinutes, 0), [activeTasks]);

  const sectionGroups = useMemo(() => {
    if (!dayBundle) return [];
    const list = viewMode === "core" ? coreTasks : activeTasks;
    return groupTasksBySection(dayBundle.sections, list);
  }, [dayBundle, activeTasks, coreTasks, viewMode]);

  if (!dayBundle) {
    return <div className="p-8 text-sm text-ink-muted">正在铺开今日手账...</div>;
  }

  const handleYesterdayAction = async (
    taskId: string,
    action: "move_to_date" | "return_to_pool" | "drop"
  ) => {
    try {
      await dataClient.deferOrDropTask(
        taskId,
        action,
        action === "move_to_date" ? todayDate : undefined,
        "昨日清零处理"
      );
      await refreshDay(todayDate);
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleQuickAdd = async (sectionId: string) => {
    const title = quickAddTitle.trim();
    if (!title) return;
    const sec = dayBundle.sections.find((s) => s.id === sectionId);
    try {
      await dataClient.upsertTask({
        planDate: dayBundle.planDate,
        sectionId,
        tier: quickAddCore ? "core" : "bonus",
        title,
        estMinutes: sec?.defaultEstMinutes ?? 30,
        points: sec?.defaultPoints ?? 15,
        steps: []
      });
      setQuickAddTitle("");
      setQuickAddCore(false);
      setQuickAddSection(null);
      await refreshDay(dayBundle.planDate);
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleSetFeeling = async (feeling: FeelingType) => {
    try {
      const next = dayBundle.dayPlan.feeling === feeling ? null : feeling;
      await dataClient.setDayFeeling(dayBundle.planDate, next, Boolean(next));
      await refreshDay(dayBundle.planDate);
      if (next) {
        pushToast({
          tone: "success",
          message: `已盖上今日体感印章：${FEELING_META[next].emoji} ${FEELING_META[next].label}`
        });
      }
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleReviewNote = async (id: string, mute: boolean) => {
    try {
      await dataClient.advanceNoteReview(id, mute);
      await refreshNotesAndReview();
      pushToast({ tone: "info", message: mute ? "已停止推送该条速记" : "已完成本轮艾宾浩斯复习" });
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleBuildLocalSummary = () => {
    const done = activeTasks.filter((t) => t.status === "done");
    const lines = [
      `今天完成了 **${done.length}/${activeTasks.length}** 项计划（累计约 ${formatMinutes(done.reduce((s, t) => s + t.estMinutes, 0))}）：`,
      ...done.map((t) => `- ${t.title}`),
      "",
      "今天的收获与感想："
    ];
    setJournalDraft((prev) => (prev.trim() ? `${prev.trim()}\n\n${lines.join("\n")}` : lines.join("\n")));
  };

  const handleAiDraftJournal = async () => {
    setJournalDraftingAi(true);
    try {
      const draft = await dataClient.aiDraftDailyJournal(dayBundle.planDate);
      setJournalDraft(draft);
      pushToast({ tone: "success", message: "已生成今日手账草稿，可自由微调后保存" });
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    } finally {
      setJournalDraftingAi(false);
    }
  };

  const handleSaveJournal = async () => {
    setSavingJournal(true);
    try {
      await dataClient.saveDailyJournal(dayBundle.planDate, journalDraft, false);
      pushToast({ tone: "success", message: "今日总结已归档" });
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    } finally {
      setSavingJournal(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-5 pb-12">
      {/* Header Bar */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-medium tracking-wide text-ink-muted uppercase">TODAY JOURNAL</p>
          <h2 className="mt-0.5 font-serif text-2xl font-bold text-ink">
            {formatFriendlyDate(dayBundle.planDate, todayDate)}
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-hairline bg-surface p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setViewMode("sections")}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 font-medium transition-colors ${
                viewMode === "sections" ? "bg-subtle text-ink" : "text-ink-muted hover:text-ink"
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              按板块
            </button>
            <button
              type="button"
              onClick={() => setViewMode("core")}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 font-medium transition-colors ${
                viewMode === "core"
                  ? "bg-terracotta-soft text-terracotta"
                  : "text-ink-muted hover:text-ink"
              }`}
            >
              <Star className="h-3.5 w-3.5" />
              主线 ({coreDone}/{coreTasks.length})
            </button>
            <button
              type="button"
              onClick={() => setViewMode("markdown")}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 font-medium transition-colors ${
                viewMode === "markdown" ? "bg-subtle text-ink" : "text-ink-muted hover:text-ink"
              }`}
            >
              <FileCode2 className="h-3.5 w-3.5" />
              Markdown
            </button>
          </div>

          {activeTasks.some((t) => t.status === "pending") && (
            <button
              type="button"
              onClick={() => setShowDisruption(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-terracotta/35 bg-terracotta-soft/70 px-3 py-1.5 text-xs font-medium text-terracotta hover:bg-terracotta-soft"
            >
              <Umbrella className="h-3.5 w-3.5" />
              临时有变
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              void setPlanDate(addDaysYmd(todayDate, 1));
              setActiveTab("plan");
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-hairline bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:bg-subtle"
          >
            <CalendarPlus className="h-3.5 w-3.5 text-sage" />
            规划明天
          </button>
        </div>
      </div>

      {/* Burnout Warning if consecutive strained/fatigued */}
      {dayBundle.calibration.burnoutWarning && (
        <div className="rounded-xl border border-amberink/30 bg-amberink-soft/70 px-4 py-2.5 text-xs text-amberink">
          🍂 {dayBundle.calibration.burnoutWarning}
        </div>
      )}

      {/* Yesterday Gentle Triage (only if yesterday had pending items) */}
      {dayBundle.yesterdayPending.length > 0 && (
        <PaperCard className="border-amberink/35 bg-amberink-soft/35">
          <div className="flex items-center justify-between gap-2 mb-2.5">
            <div>
              <h3 className="font-serif text-sm font-semibold text-ink">
                昨日轻清零（{dayBundle.yesterdayPending.length} 条未完成，不会自动积压）
              </h3>
              <p className="text-xs text-ink-muted">花 3 秒决定它们的去向，清空今天的心理包袱。</p>
            </div>
          </div>
          <div className="space-y-2">
            {dayBundle.yesterdayPending.map((yt) => (
              <div
                key={yt.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-hairline bg-surface px-3 py-2 text-xs"
              >
                <span className="font-medium text-ink">{yt.title}</span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleYesterdayAction(yt.id, "move_to_date")}
                    className="rounded-md bg-sage-soft px-2.5 py-1 font-medium text-sage hover:bg-sage hover:text-white"
                  >
                    移入今天
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleYesterdayAction(yt.id, "return_to_pool")}
                    className="rounded-md bg-subtle px-2.5 py-1 text-ink hover:bg-hairline"
                  >
                    退回目标池
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleYesterdayAction(yt.id, "drop")}
                    className="rounded-md px-2 py-1 text-ink-muted hover:text-dangerink"
                  >
                    放弃
                  </button>
                </div>
              </div>
            ))}
          </div>
        </PaperCard>
      )}

      {/* Top Core Progress Strip */}
      <PaperCard className="flex flex-wrap items-center justify-between gap-4 py-3">
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <StampBadge tone={coreTasks.length > 0 && coreDone === coreTasks.length ? "sage" : "terracotta"}>
            <Star className="h-3 w-3" fill="currentColor" />
            主线 {coreDone}/{coreTasks.length}
          </StampBadge>
          <span className="text-ink-muted tabular-nums">
            总进度 <strong className="text-ink">{totalDone}/{activeTasks.length}</strong> · 预计共{" "}
            <strong className="text-ink">{formatMinutes(totalMins)}</strong>
          </span>
          {dayBundle.dayPlan.mitStakeCoins > 0 && (
            <StampBadge tone={dayBundle.dayPlan.mitStakeSettled ? "sage" : "amber"}>
              押注 {dayBundle.dayPlan.mitStakeCoins} 金币
              {dayBundle.dayPlan.mitStakeSettled ? "（已退还）" : "（完成主线即退）"}
            </StampBadge>
          )}
          {dayBundle.dayPlan.mitBonusAwarded && (
            <StampBadge tone="sage">✨ 今日主线全勤加成已到手</StampBadge>
          )}
          {dayBundle.dayPlan.excusedDisruption && (
            <StampBadge tone="muted">
              ☂️ 已启用意外豁免（{dayBundle.dayPlan.disruptionNote || "临时有变"}）
            </StampBadge>
          )}
        </div>
        <button
          type="button"
          onClick={() => {
            void setPlanDate(dayBundle.planDate);
            setActiveTab("plan");
          }}
          className="inline-flex items-center gap-1 text-xs font-medium text-terracotta hover:underline"
        >
          进入规划工作台（AI 协作）
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </PaperCard>

      {/* Main Task Area: Markdown 1:1 OR Sectioned Warm Paper Cards */}
      {viewMode === "markdown" ? (
        <MarkdownPlanPanel
          planDate={dayBundle.planDate}
          onApplied={() => refreshDay(dayBundle.planDate)}
          onSwitchToCards={() => setViewMode("sections")}
        />
      ) : activeTasks.length === 0 ? (
        <EmptyPaper
          title="今天的手账页还是空白的"
          subtitle="不规划的日子就是自由休息日，零扣分、零积压。准备好了随时进入规划工作台，或切到 Markdown 模式快速写下 2~3 件今天想做的事。"
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <button
                type="button"
                onClick={() => {
                  void setPlanDate(dayBundle.planDate);
                  setActiveTab("plan");
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-terracotta px-4 py-2 text-xs font-medium text-white hover:opacity-90"
              >
                <Sparkles className="h-3.5 w-3.5" />
                去规划今天（支持 AI 多方案）
              </button>
              <button
                type="button"
                onClick={() => setViewMode("markdown")}
                className="inline-flex items-center gap-1.5 rounded-xl border border-hairline bg-surface px-4 py-2 text-xs font-medium text-ink hover:bg-subtle"
              >
                <FileCode2 className="h-3.5 w-3.5" />
                直接写 Markdown 大纲
              </button>
            </div>
          }
        />
      ) : (
        <div className="space-y-4">
          {sectionGroups.map(({ section, tasks }) => {
            const secDone = tasks.filter((t) => t.status === "done").length;
            return (
              <PaperCard key={section.id} className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <SectionDot color={section.color} size={10} />
                    <h3 className="font-serif text-base font-semibold text-ink">{section.name}</h3>
                    <span className="rounded-full bg-subtle px-2 py-0.5 text-[11px] text-ink-muted tabular-nums">
                      {secDone}/{tasks.length}
                    </span>
                  </div>
                  {section.id !== "__orphan__" && (
                    <button
                      type="button"
                      onClick={() => {
                        setQuickAddSection((cur) => (cur === section.id ? null : section.id));
                        setQuickAddTitle("");
                      }}
                      className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-ink-muted hover:bg-subtle hover:text-ink"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      加一条
                    </button>
                  )}
                </div>

                <div className="space-y-2">
                  {tasks.map((task) => (
                    <TaskRowCard
                      key={task.id}
                      task={task}
                      sections={dayBundle.sections}
                      onChanged={() => refreshDay(dayBundle.planDate)}
                    />
                  ))}
                </div>

                {quickAddSection === section.id && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void handleQuickAdd(section.id);
                    }}
                    className="flex flex-wrap items-center gap-2 pt-1"
                  >
                    <input
                      autoFocus
                      value={quickAddTitle}
                      onChange={(e) => setQuickAddTitle(e.target.value)}
                      placeholder={`在「${section.name}」新增具体任务（回车保存）...`}
                      className="flex-1 min-w-[200px] rounded-lg border border-hairline bg-canvas/70 px-3 py-1.5 text-sm text-ink focus:border-terracotta focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setQuickAddCore((v) => !v)}
                      className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs ${
                        quickAddCore
                          ? "border-terracotta/50 bg-terracotta-soft text-terracotta"
                          : "border-hairline bg-surface text-ink-muted"
                      }`}
                    >
                      <Star className="h-3.5 w-3.5" fill={quickAddCore ? "currentColor" : "none"} />
                      主线
                    </button>
                    <button
                      type="submit"
                      className="rounded-lg bg-sage px-3 py-1.5 text-xs font-medium text-white hover:opacity-90"
                    >
                      添加
                    </button>
                  </form>
                )}
              </PaperCard>
            );
          })}
        </div>
      )}

      {/* Evening Wrap-Up: Feeling Stamp + Ebbinghaus Review + Auto-drafted Journal */}
      <div className="grid gap-4 pt-2 lg:grid-cols-2">
        {/* Left: Feeling Stamp & Journal */}
        <PaperCard className="space-y-4">
          <div>
            <h3 className="font-serif text-base font-semibold text-ink">今日体感印章</h3>
            <p className="mt-0.5 text-xs text-ink-muted">
              不只是看有没有做完——记录真实感受，系统会在你连续勉强时主动建议减压。
            </p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              {(Object.keys(FEELING_META) as FeelingType[]).map((key) => {
                const meta = FEELING_META[key];
                const selected = dayBundle.dayPlan.feeling === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => void handleSetFeeling(key)}
                    className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-left text-xs transition-all ${
                      selected
                        ? `${meta.toneClass} font-semibold shadow-sm`
                        : "border-hairline bg-canvas/50 text-ink hover:bg-subtle"
                    }`}
                  >
                    <span className="text-base">{meta.emoji}</span>
                    <div>
                      <div>{meta.label}</div>
                      <div className="text-[10px] opacity-75">{meta.hint}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="border-t border-hairline pt-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h4 className="font-serif text-sm font-semibold text-ink">今日小结</h4>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleBuildLocalSummary}
                  className="rounded-lg border border-hairline bg-subtle/70 px-2.5 py-1 text-[11px] text-ink hover:bg-hairline"
                >
                  套用今日清单
                </button>
                <button
                  type="button"
                  disabled={journalDraftingAi}
                  onClick={() => void handleAiDraftJournal()}
                  className="inline-flex items-center gap-1 rounded-lg bg-terracotta-soft px-2.5 py-1 text-[11px] font-medium text-terracotta hover:bg-terracotta hover:text-white disabled:opacity-50"
                >
                  <Sparkles className="h-3 w-3" />
                  {journalDraftingAi ? "整理中..." : "AI 润色草稿"}
                </button>
              </div>
            </div>
            <textarea
              rows={4}
              value={journalDraft}
              onChange={(e) => setJournalDraft(e.target.value)}
              placeholder="不用面对空白页发呆：点上面一键汇总今日成果，再随手补两句真情实感就好..."
              className="w-full rounded-xl border border-hairline bg-canvas/70 p-3 text-sm text-ink focus:border-terracotta focus:outline-none"
            />
            <div className="flex justify-end">
              <button
                type="button"
                disabled={savingJournal}
                onClick={() => void handleSaveJournal()}
                className="rounded-lg bg-sage px-3.5 py-1.5 text-xs font-medium text-white hover:opacity-90 disabled:opacity-50"
              >
                {savingJournal ? "保存中..." : "保存今日小结"}
              </button>
            </div>
          </div>
        </PaperCard>

        {/* Right: Ebbinghaus Spaced Review */}
        <PaperCard className="space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="flex items-center gap-1.5 font-serif text-base font-semibold text-ink">
                <BookOpen className="h-4 w-4 text-sage" />
                记忆重温（艾宾浩斯）
              </h3>
              <p className="mt-0.5 text-xs text-ink-muted">
                1 天 / 1 周 / 2 周 / 1 月前记下的速记与小结，顺眼扫一眼就完成复习。
              </p>
            </div>
            <StampBadge tone="sage">{ebbinghaus.length} 条待温习</StampBadge>
          </div>

          {ebbinghaus.length === 0 ? (
            <div className="rounded-xl border border-dashed border-hairline bg-subtle/30 px-4 py-8 text-center text-xs text-ink-muted">
              今天没有到期的重温卡片。平时多用速记记下好句子和灵感，它们会在合适的时间回来提醒你。
            </div>
          ) : (
            <div className="max-h-[340px] space-y-2.5 overflow-y-auto pr-1">
              {ebbinghaus.map((item) => (
                <div
                  key={`${item.kind}:${item.id}`}
                  className="rounded-xl border border-hairline bg-canvas/60 p-3 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <StampBadge tone={item.kind === "note" ? "amber" : "sage"}>
                      {item.stageLabel} · {item.sourceDate}
                    </StampBadge>
                    {item.kind === "note" && (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => void handleReviewNote(item.id, false)}
                          className="inline-flex items-center gap-1 rounded-md bg-sage-soft px-2 py-0.5 font-medium text-sage hover:bg-sage hover:text-white"
                        >
                          <CheckCircle2 className="h-3 w-3" />
                          已复习
                        </button>
                        <button
                          type="button"
                          title="以后不再推送"
                          onClick={() => void handleReviewNote(item.id, true)}
                          className="rounded-md p-1 text-ink-muted hover:bg-subtle hover:text-ink"
                        >
                          <EyeOff className="h-3 w-3" />
                        </button>
                      </div>
                    )}
                  </div>
                  <MarkdownView content={item.contentMd} className="text-xs" />
                </div>
              ))}
            </div>
          )}
        </PaperCard>
      </div>

      {showDisruption && (
        <AiDisruptionModal
          bundle={dayBundle}
          onClose={() => setShowDisruption(false)}
          onApplied={() => refreshDay(dayBundle.planDate)}
        />
      )}
    </div>
  );
}
