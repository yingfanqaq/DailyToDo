import { useEffect, useMemo, useState } from "react";
import {
  BookmarkPlus,
  Calendar,
  FileCode2,
  FolderPlus,
  LayoutGrid,
  Lightbulb,
  Lock,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  X
} from "lucide-react";
import { dataClient } from "../../api/tauriTransport";
import { EmptyPaper, PaperCard, SectionDot, StampBadge } from "../../components/PaperUI";
import { useAppStore } from "../../stores/useAppStore";
import type { AiPlanProposal, AiPlanResponse, Goal, PlaybookStep, Section } from "../../types";
import {
  addDaysYmd,
  daysUntil,
  evaluateDayLoad,
  formatCoins,
  formatFriendlyDate,
  formatMinutes,
  groupTasksBySection
} from "../../utils/format";
import { MarkdownPlanPanel } from "../today/MarkdownPlanPanel";
import { TaskRowCard } from "../today/TaskRowCard";

interface PlanStudioViewProps {
  mdModeToggleSignal: number;
}

const SECTION_COLORS = ["#C46849", "#4E7A5B", "#5B7B8C", "#8B6F4E", "#C78A28", "#7B5E7B"];

export function PlanStudioView({ mdModeToggleSignal }: PlanStudioViewProps) {
  const {
    dayBundle,
    planDate,
    todayDate,
    sections,
    goals,
    coinBalance,
    userProfile,
    setPlanDate,
    refreshDay,
    refreshGoalsAndSections,
    setUserProfile,
    setActiveTab,
    pushToast
  } = useAppStore();

  const [editMode, setEditMode] = useState<"cards" | "markdown">("cards");
  const [mdInsert, setMdInsert] = useState<{ token: number; snippet: string } | null>(null);

  // Section creator
  const [showSecForm, setShowSecForm] = useState(false);
  const [secName, setSecName] = useState("");
  const [secUnit, setSecUnit] = useState("次");
  const [secColor, setSecColor] = useState(SECTION_COLORS[0]);

  // Goal creator/editor (supports Playbook steps!)
  const [goalModalOpen, setGoalModalOpen] = useState(false);
  const [editingGoalId, setEditingGoalId] = useState<string | null>(null);
  const [gTitle, setGTitle] = useState("");
  const [gKind, setGKind] = useState<"goal" | "routine">("goal");
  const [gSectionId, setGSectionId] = useState("");
  const [gDeadline, setGDeadline] = useState("");
  const [gEst, setGEst] = useState("30");
  const [gPoints, setGPoints] = useState("20");
  const [gNotes, setGNotes] = useState("");
  const [gSteps, setGSteps] = useState<PlaybookStep[]>([]);
  const [newStepTitle, setNewStepTitle] = useState("");
  const [newStepMins, setNewStepMins] = useState("");

  // AI multi-proposal planning
  const [aiPrompt, setAiPrompt] = useState("");
  const [aiLoading, setAiLoading] = useState(false);
  const [aiResponse, setAiResponse] = useState<AiPlanResponse | null>(null);
  const [memorySaved, setMemorySaved] = useState(false);
  const [stakeCoins, setStakeCoins] = useState(0);

  useEffect(() => {
    if (mdModeToggleSignal > 0) {
      setEditMode((prev) => (prev === "markdown" ? "cards" : "markdown"));
    }
  }, [mdModeToggleSignal]);

  const activeTasks = useMemo(
    () => (dayBundle?.tasks ?? []).filter((t) => t.status === "pending" || t.status === "done"),
    [dayBundle]
  );

  const loadEval = useMemo(() => {
    if (!dayBundle) return null;
    return evaluateDayLoad(
      activeTasks,
      dayBundle.calibration.avgCompletedCount7d,
      dayBundle.calibration.avgCompletedMinutes7d
    );
  }, [dayBundle, activeTasks]);

  const sectionGroups = useMemo(
    () => (dayBundle ? groupTasksBySection(dayBundle.sections, activeTasks) : []),
    [dayBundle, activeTasks]
  );

  const openNewGoal = (sectionId?: string) => {
    setEditingGoalId(null);
    setGTitle("");
    setGKind("goal");
    setGSectionId(sectionId ?? sections[0]?.id ?? "");
    setGDeadline("");
    setGEst("30");
    setGPoints("20");
    setGNotes("");
    setGSteps([]);
    setGoalModalOpen(true);
  };

  const openEditGoal = (g: Goal) => {
    setEditingGoalId(g.id);
    setGTitle(g.title);
    setGKind(g.kind);
    setGSectionId(g.sectionId);
    setGDeadline(g.deadlineDate ?? "");
    setGEst(String(g.defaultEstMinutes));
    setGPoints(String(g.defaultPoints));
    setGNotes(g.notes);
    setGSteps(g.playbookSteps);
    setGoalModalOpen(true);
  };

  const handleSaveSection = async () => {
    if (!secName.trim()) return;
    try {
      await dataClient.upsertSection({
        name: secName.trim(),
        color: secColor,
        unit: secUnit.trim() || "次",
        defaultEstMinutes: 30,
        defaultPoints: 15
      });
      setSecName("");
      setShowSecForm(false);
      await refreshGoalsAndSections();
      await refreshDay(planDate);
      pushToast({ tone: "success", message: `已创建板块「${secName.trim()}」` });
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleSaveGoal = async () => {
    if (!gTitle.trim() || !gSectionId) return;
    try {
      await dataClient.upsertGoal({
        id: editingGoalId ?? undefined,
        title: gTitle.trim(),
        kind: gKind,
        sectionId: gSectionId,
        deadlineDate: gDeadline.trim() || null,
        defaultEstMinutes: Math.max(5, Number(gEst) || 30),
        defaultPoints: Math.max(0, Number(gPoints) || 15),
        playbookSteps: gSteps,
        notes: gNotes.trim()
      });
      setGoalModalOpen(false);
      await refreshGoalsAndSections();
      pushToast({ tone: "success", message: editingGoalId ? "目标模板已更新" : "已加入目标池" });
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleDeleteGoal = async (id: string) => {
    try {
      await dataClient.deleteGoal(id);
      await refreshGoalsAndSections();
      pushToast({ tone: "info", message: "已移除目标" });
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleAddGoalToDraft = async (goal: Goal) => {
    const sec = sections.find((s) => s.id === goal.sectionId);
    if (editMode === "markdown") {
      const lines = [
        `## ${sec?.name ?? "未分类"}`,
        `- [ ] ${goal.title} (${goal.defaultEstMinutes}m, +${goal.defaultPoints})`,
        ...goal.playbookSteps.map(
          (st) => `  - [ ] ${st.title}${st.estMinutes ? ` (${st.estMinutes}m)` : ""}`
        )
      ];
      setMdInsert({ token: Date.now(), snippet: lines.join("\n") });
      pushToast({ tone: "info", message: `已将「${goal.title}」插入 Markdown 草稿` });
      return;
    }

    try {
      const coreCount = activeTasks.filter((t) => t.tier === "core").length;
      await dataClient.upsertTask({
        planDate,
        goalId: goal.id,
        sectionId: goal.sectionId,
        tier: coreCount < 2 ? "core" : "bonus",
        title: goal.title,
        estMinutes: goal.defaultEstMinutes,
        points: goal.defaultPoints,
        steps: goal.playbookSteps.map((s) => ({ ...s, done: false }))
      });
      await refreshDay(planDate);
      pushToast({ tone: "success", message: `已加入「${goal.title}」到 ${planDate}` });
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleAskAiProposals = async () => {
    if (!aiPrompt.trim()) {
      pushToast({ tone: "info", message: "说说你的安排或可用时间，或者粘一段原始任务清单进来吧" });
      return;
    }
    setAiLoading(true);
    setMemorySaved(false);
    try {
      const resp = await dataClient.aiProposeDayPlan(planDate, "plan", aiPrompt.trim());
      setAiResponse(resp);
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    } finally {
      setAiLoading(false);
    }
  };

  const handleApplyProposal = async (proposal: AiPlanProposal) => {
    try {
      const grouped = new Map<string, string[]>();
      // Keep any already-completed tasks intact
      const secById = new Map(sections.map((s) => [s.id, s.name]));
      for (const doneTask of activeTasks.filter((t) => t.status === "done")) {
        const sname = secById.get(doneTask.sectionId) ?? "未分类";
        const arr = grouped.get(sname) ?? [];
        arr.push(
          `- [x] ${doneTask.tier === "core" ? "★ " : ""}${doneTask.title} (${doneTask.estMinutes}m, +${doneTask.points})`
        );
        grouped.set(sname, arr);
      }

      for (const pt of proposal.tasks) {
        const arr = grouped.get(pt.sectionName) ?? [];
        arr.push(
          `- [ ] ${pt.tier === "core" ? "★ " : ""}${pt.title} (${pt.estMinutes}m, +${pt.points})`
        );
        for (const st of pt.steps) {
          arr.push(`  - [ ] ${st.title}${st.estMinutes ? ` (${st.estMinutes}m)` : ""}`);
        }
        grouped.set(pt.sectionName, arr);
      }

      const md = Array.from(grouped.entries())
        .map(([sec, lines]) => `## ${sec}\n${lines.join("\n")}`)
        .join("\n\n");

      const summary = await dataClient.applyDayMarkdown(planDate, md);
      useAppStore.getState().setDayBundle(summary.bundle);
      await refreshGoalsAndSections();
      pushToast({
        tone: "success",
        message: `已导入「${proposal.label}」到草案，你可继续手改或切 Markdown 微调`
      });
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleSaveMemorySuggestion = async (suggestion: string) => {
    try {
      const next = userProfile.trim() ? `${userProfile.trim()}\n- ${suggestion}` : `- ${suggestion}`;
      const saved = await dataClient.saveUserProfile(next);
      setUserProfile(saved);
      setMemorySaved(true);
      pushToast({ tone: "success", message: "已顺手写入你的阶段背景卡" });
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleLockPlan = async () => {
    try {
      const updated = await dataClient.lockDayPlan(planDate, stakeCoins);
      useAppStore.getState().setDayBundle(updated);
      pushToast({
        tone: "success",
        message:
          stakeCoins > 0
            ? `已锁定 ${planDate} 计划（押注 ${updated.dayPlan.mitStakeCoins} 金币，完成主线退还+全勤加成）`
            : `已确认 ${planDate} 计划，开始专注执行吧！`
      });
      if (planDate === todayDate) {
        setActiveTab("today");
      }
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    }
  };

  const tomorrowDate = addDaysYmd(todayDate, 1);

  return (
    <div className="mx-auto max-w-6xl space-y-4 pb-12">
      {/* Top Bar: Date Switcher & Mode Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-medium tracking-wide text-ink-muted uppercase">PLAN STUDIO</p>
          <h2 className="mt-0.5 font-serif text-2xl font-bold text-ink">
            规划工作台 · {formatFriendlyDate(planDate, todayDate)}
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-hairline bg-surface p-0.5 text-xs">
            <button
              type="button"
              onClick={() => void setPlanDate(todayDate)}
              className={`rounded-lg px-3 py-1.5 font-medium ${
                planDate === todayDate ? "bg-subtle text-ink" : "text-ink-muted hover:text-ink"
              }`}
            >
              今天
            </button>
            <button
              type="button"
              onClick={() => void setPlanDate(tomorrowDate)}
              className={`rounded-lg px-3 py-1.5 font-medium ${
                planDate === tomorrowDate ? "bg-subtle text-ink" : "text-ink-muted hover:text-ink"
              }`}
            >
              明天
            </button>
            <label className="flex items-center gap-1 px-2 text-ink-muted">
              <Calendar className="h-3.5 w-3.5" />
              <input
                type="date"
                value={planDate}
                onChange={(e) => e.target.value && void setPlanDate(e.target.value)}
                className="bg-transparent text-xs text-ink focus:outline-none"
              />
            </label>
          </div>

          <div className="inline-flex rounded-xl border border-hairline bg-surface p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setEditMode("cards")}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 font-medium ${
                editMode === "cards" ? "bg-subtle text-ink" : "text-ink-muted hover:text-ink"
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              手账卡片
            </button>
            <button
              type="button"
              onClick={() => setEditMode("markdown")}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 font-medium ${
                editMode === "markdown" ? "bg-subtle text-ink" : "text-ink-muted hover:text-ink"
              }`}
            >
              <FileCode2 className="h-3.5 w-3.5" />
              Markdown (Cmd+E)
            </button>
          </div>
        </div>
      </div>

      {/* Main Split Workspace */}
      <div className="grid gap-5 lg:grid-cols-12">
        {/* Left Pane: Sections & Goal/Playbook Pool (5 cols) */}
        <div className="space-y-4 lg:col-span-5">
          <PaperCard className="space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-serif text-base font-semibold text-ink">目标池 & 常驻素材库</h3>
                <p className="text-[11px] text-ink-muted">
                  只作参考菜单，绝不自动强制生成任务。点 `+` 夹进右侧草案。
                </p>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setShowSecForm((v) => !v)}
                  title="新建板块"
                  className="inline-flex items-center gap-1 rounded-lg border border-hairline bg-surface px-2 py-1 text-xs text-ink-muted hover:text-ink"
                >
                  <FolderPlus className="h-3.5 w-3.5" />
                  板块
                </button>
                <button
                  type="button"
                  onClick={() => openNewGoal()}
                  className="inline-flex items-center gap-1 rounded-lg bg-sage px-2.5 py-1 text-xs font-medium text-white hover:opacity-90"
                >
                  <BookmarkPlus className="h-3.5 w-3.5" />
                  新目标
                </button>
              </div>
            </div>

            {showSecForm && (
              <div className="rounded-xl border border-hairline bg-canvas/70 p-3 space-y-2">
                <div className="flex items-center gap-2">
                  <input
                    value={secName}
                    onChange={(e) => setSecName(e.target.value)}
                    placeholder="新板块名，如：英语、日语、科研..."
                    className="flex-1 rounded-lg border border-hairline bg-surface px-2.5 py-1.5 text-xs text-ink"
                  />
                  <input
                    value={secUnit}
                    onChange={(e) => setSecUnit(e.target.value)}
                    placeholder="单位"
                    className="w-14 rounded-lg border border-hairline bg-surface px-2 py-1.5 text-xs text-ink"
                  />
                </div>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    {SECTION_COLORS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setSecColor(c)}
                        className={`h-5 w-5 rounded-full ${secColor === c ? "ring-2 ring-ink ring-offset-1" : ""}`}
                        style={{ backgroundColor: c }}
                      />
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleSaveSection()}
                    className="rounded-lg bg-terracotta px-3 py-1 text-xs font-medium text-white"
                  >
                    添加板块
                  </button>
                </div>
              </div>
            )}

            <div className="max-h-[560px] space-y-3 overflow-y-auto pr-1">
              {sections.map((sec: Section) => {
                const secGoals = goals.filter((g) => g.sectionId === sec.id);
                return (
                  <div key={sec.id} className="space-y-1.5">
                    <div className="flex items-center justify-between px-1">
                      <div className="flex items-center gap-2">
                        <SectionDot color={sec.color} size={8} />
                        <span className="text-xs font-semibold text-ink">{sec.name}</span>
                        <span className="text-[11px] text-ink-muted">({secGoals.length})</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => openNewGoal(sec.id)}
                        className="text-[11px] text-ink-muted hover:text-terracotta"
                      >
                        + 添加
                      </button>
                    </div>

                    {secGoals.length === 0 ? (
                      <div className="rounded-lg border border-dashed border-hairline/70 px-3 py-2 text-[11px] text-ink-muted">
                        暂无预设目标，点右上角 `+ 添加`（如英语精听、论文阅读）
                      </div>
                    ) : (
                      secGoals.map((goal) => {
                        const leftDays = daysUntil(goal.deadlineDate, todayDate);
                        return (
                          <div
                            key={goal.id}
                            className="group flex items-start justify-between gap-2 rounded-xl border border-hairline bg-canvas/55 px-3 py-2 hover:border-terracotta/40"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-xs font-medium text-ink">{goal.title}</span>
                                {goal.playbookSteps.length > 0 && (
                                  <span className="rounded bg-sage-soft px-1.5 py-0.5 text-[10px] text-sage">
                                    {goal.playbookSteps.length} 步方法
                                  </span>
                                )}
                                {leftDays !== null && (
                                  <span
                                    className={`rounded px-1.5 py-0.5 text-[10px] tabular-nums ${
                                      leftDays <= 14
                                        ? "bg-terracotta-soft text-terracotta font-medium"
                                        : "bg-subtle text-ink-muted"
                                    }`}
                                  >
                                    {leftDays >= 0 ? `剩 ${leftDays} 天` : `已过 ${-leftDays} 天`}
                                  </span>
                                )}
                              </div>
                              {goal.notes && (
                                <p className="mt-0.5 truncate text-[11px] text-ink-muted">
                                  {goal.notes}
                                </p>
                              )}
                              <div className="mt-0.5 text-[10px] text-ink-muted tabular-nums">
                                约 {goal.defaultEstMinutes}m · +{formatCoins(goal.defaultPoints)} 金币
                              </div>
                            </div>

                            <div className="flex shrink-0 items-center gap-1">
                              <button
                                type="button"
                                onClick={() => openEditGoal(goal)}
                                className="rounded p-1 text-ink-muted opacity-0 hover:bg-subtle hover:text-ink group-hover:opacity-100"
                                title="编辑目标/方法步骤"
                              >
                                <Pencil className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDeleteGoal(goal.id)}
                                className="rounded p-1 text-ink-muted opacity-0 hover:bg-dangerink-soft hover:text-dangerink group-hover:opacity-100"
                                title="删除目标"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleAddGoalToDraft(goal)}
                                title="加入今日草案"
                                className="rounded-lg bg-sage-soft p-1.5 text-sage hover:bg-sage hover:text-white"
                              >
                                <Plus className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                );
              })}
            </div>
          </PaperCard>
        </div>

        {/* Right Pane: Load Calibration + Draft (Cards <-> MD) + AI Multi-Proposal (7 cols) */}
        <div className="space-y-4 lg:col-span-7">
          {/* Load Calibration Strip */}
          {loadEval && dayBundle && (
            <div
              className={`rounded-xl border px-4 py-3 text-xs ${
                loadEval.status === "heavy"
                  ? "border-terracotta/40 bg-terracotta-soft/60 text-terracotta"
                  : loadEval.status === "balanced"
                    ? "border-sage/35 bg-sage-soft/60 text-sage"
                    : "border-hairline bg-surface text-ink-muted"
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium">{loadEval.message}</span>
                <span className="tabular-nums opacity-85">
                  主线 {loadEval.coreCount} · 共 {loadEval.totalTasks} 项 · {formatMinutes(loadEval.totalMinutes)}
                </span>
              </div>
              {dayBundle.calibration.burnoutWarning && (
                <div className="mt-1.5 text-amberink">🍂 {dayBundle.calibration.burnoutWarning}</div>
              )}
            </div>
          )}

          {/* Draft Editor: Cards OR 1:1 Markdown */}
          {editMode === "markdown" ? (
            <MarkdownPlanPanel
              planDate={planDate}
              externalInsert={mdInsert}
              onApplied={() => refreshDay(planDate)}
              onSwitchToCards={() => setEditMode("cards")}
            />
          ) : (
            <PaperCard className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-serif text-base font-semibold text-ink">
                  {planDate} 计划草案
                </h3>
                <button
                  type="button"
                  onClick={() => setEditMode("markdown")}
                  className="inline-flex items-center gap-1 text-xs text-terracotta hover:underline"
                >
                  <FileCode2 className="h-3.5 w-3.5" />
                  切到 Markdown 批量编辑
                </button>
              </div>

              {activeTasks.length === 0 ? (
                <EmptyPaper
                  title="草案还是空的"
                  subtitle="点左侧目标 `+` 加入，或切到 Markdown 直接敲，也可以在下方用自然语言让 DeepSeek 给你出 2~3 套具体方案。"
                />
              ) : (
                <div className="space-y-3">
                  {sectionGroups.map(({ section, tasks }) => (
                    <div key={section.id} className="space-y-1.5">
                      <div className="flex items-center gap-2 text-xs font-semibold text-ink-muted">
                        <SectionDot color={section.color} size={8} />
                        {section.name}
                      </div>
                      <div className="space-y-1.5">
                        {tasks.map((task) => (
                          <TaskRowCard
                            key={task.id}
                            task={task}
                            sections={sections}
                            onChanged={() => refreshDay(planDate)}
                          />
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Lock Plan + Optional Bounded MIT Stake */}
              {activeTasks.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-hairline pt-3">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
                    <span>主线轻押注（封顶防负债）：</span>
                    {[0, 10, 20].map((v) => {
                      const disabled = v > coinBalance;
                      return (
                        <button
                          key={v}
                          type="button"
                          disabled={disabled}
                          onClick={() => setStakeCoins(v)}
                          className={`rounded-lg border px-2.5 py-1 tabular-nums ${
                            stakeCoins === v
                              ? "border-amberink bg-amberink-soft font-semibold text-amberink"
                              : "border-hairline bg-canvas text-ink-muted hover:text-ink disabled:opacity-40"
                          }`}
                        >
                          {v === 0 ? "不押注" : `${v} 金币`}
                        </button>
                      );
                    })}
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleLockPlan()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-sage px-4 py-2 text-xs font-medium text-white hover:opacity-90"
                  >
                    <Lock className="h-3.5 w-3.5" />
                    确认并开始 {planDate === todayDate ? "今日手账" : "保存计划"}
                  </button>
                </div>
              )}
            </PaperCard>
          )}

          {/* DeepSeek Multi-Proposal Co-Pilot Box */}
          <PaperCard className="space-y-3 border-terracotta/25">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-terracotta" />
                <h3 className="font-serif text-sm font-semibold text-ink">
                  AI 规划副驾驶（自然语言 → 多方案对比选择）
                </h3>
              </div>
              <span className="text-[11px] text-ink-muted">自动参考你的阶段画像、截止日与方法步骤</span>
            </div>

            <textarea
              rows={3}
              value={aiPrompt}
              onChange={(e) => setAiPrompt(e.target.value)}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                  e.preventDefault();
                  void handleAskAiProposals();
                }
              }}
              placeholder="说人话就行，例如：明天上午满课，下午晚上大概 4 小时，我想读《Attention》论文和练一次英语精听，最近不太想学日语只想保底；或者直接贴一段格式混乱的计划表让我帮你整理..."
              className="w-full rounded-xl border border-hairline bg-canvas/70 p-3 text-sm text-ink focus:border-terracotta focus:outline-none"
            />

            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-ink-muted">Cmd+Enter 发送 · 选完方案后仍可自由手改或追问</span>
              <button
                type="button"
                disabled={aiLoading}
                onClick={() => void handleAskAiProposals()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-terracotta px-4 py-2 text-xs font-medium text-white hover:opacity-90 disabled:opacity-50"
              >
                <Sparkles className="h-3.5 w-3.5" />
                {aiLoading ? "DeepSeek 正在思考方案..." : "生成 2~3 套备选方案"}
              </button>
            </div>

            {aiResponse && (
              <div className="space-y-3 border-t border-hairline pt-3">
                {aiResponse.calibrationNote && (
                  <div className="rounded-xl bg-amberink-soft/75 px-3.5 py-2 text-xs text-amberink">
                    🧭 {aiResponse.calibrationNote}
                  </div>
                )}

                {aiResponse.memorySuggestion && !memorySaved && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-sage/50 bg-sage-soft/50 px-3 py-2 text-xs">
                    <span className="flex items-center gap-1.5 text-ink">
                      <Lightbulb className="h-3.5 w-3.5 text-sage" />
                      顺手记住这条长期偏好？「{aiResponse.memorySuggestion}」
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleSaveMemorySuggestion(aiResponse.memorySuggestion!)}
                      className="rounded-lg bg-sage px-2.5 py-1 text-[11px] font-medium text-white"
                    >
                      写入阶段背景卡
                    </button>
                  </div>
                )}

                <div className="grid gap-3 md:grid-cols-2">
                  {aiResponse.proposals.map((prop) => (
                    <div
                      key={prop.id}
                      className="flex flex-col justify-between rounded-xl border border-hairline bg-canvas/65 p-3.5"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-serif text-sm font-semibold text-ink">
                            {prop.label}
                          </span>
                          <StampBadge tone="muted">{formatMinutes(prop.estimatedMinutes)}</StampBadge>
                        </div>
                        <p className="mt-1 text-xs text-ink-muted">{prop.rationale}</p>
                        <ul className="mt-2.5 space-y-1.5 text-xs text-ink">
                          {prop.tasks.map((t, idx) => (
                            <li key={idx} className="space-y-0.5">
                              <div className="flex items-center justify-between gap-2">
                                <span className="truncate">
                                  <span className="text-ink-muted">[{t.sectionName}]</span>{" "}
                                  {t.tier === "core" ? "★ " : ""}
                                  {t.title}
                                </span>
                                <span className="shrink-0 text-[11px] text-ink-muted tabular-nums">
                                  {t.estMinutes}m
                                </span>
                              </div>
                              {t.steps.length > 0 && (
                                <div className="pl-3 text-[11px] text-ink-muted">
                                  步骤：{t.steps.map((s) => s.title).join(" → ")}
                                </div>
                              )}
                            </li>
                          ))}
                        </ul>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleApplyProposal(prop)}
                        className="mt-3 w-full rounded-lg bg-sage py-1.5 text-xs font-medium text-white hover:opacity-90"
                      >
                        采用此方案到草案
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </PaperCard>
        </div>
      </div>

      {/* Goal & Playbook Editor Modal */}
      {goalModalOpen && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
          onClick={() => setGoalModalOpen(false)}
        >
          <div
            className="paper-card max-h-[86vh] w-full max-w-lg overflow-y-auto p-5 space-y-3.5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="font-serif text-lg font-semibold text-ink">
                {editingGoalId ? "编辑目标 / 方法模板" : "新建目标 / 常驻参考"}
              </h3>
              <button
                type="button"
                onClick={() => setGoalModalOpen(false)}
                className="rounded-lg p-1 text-ink-muted hover:bg-subtle"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-xs text-ink-muted sm:col-span-2">
                名称
                <input
                  value={gTitle}
                  onChange={(e) => setGTitle(e.target.value)}
                  placeholder="例如：英语精听 / 论文精读 / 多邻国"
                  className="w-full rounded-lg border border-hairline bg-canvas/70 px-3 py-2 text-sm text-ink"
                />
              </label>
              <label className="space-y-1 text-xs text-ink-muted">
                所属板块
                <select
                  value={gSectionId}
                  onChange={(e) => setGSectionId(e.target.value)}
                  className="w-full rounded-lg border border-hairline bg-canvas/70 px-2.5 py-2 text-xs text-ink"
                >
                  {sections.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1 text-xs text-ink-muted">
                类型
                <select
                  value={gKind}
                  onChange={(e) => setGKind(e.target.value as "goal" | "routine")}
                  className="w-full rounded-lg border border-hairline bg-canvas/70 px-2.5 py-2 text-xs text-ink"
                >
                  <option value="goal">长期目标 / 项目</option>
                  <option value="routine">常驻例行参考</option>
                </select>
              </label>
              <label className="space-y-1 text-xs text-ink-muted">
                可选截止日（考试/截稿倒计时）
                <input
                  type="date"
                  value={gDeadline}
                  onChange={(e) => setGDeadline(e.target.value)}
                  className="w-full rounded-lg border border-hairline bg-canvas/70 px-2.5 py-1.5 text-xs text-ink"
                />
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1 text-xs text-ink-muted">
                  预计(分钟)
                  <input
                    type="number"
                    min={5}
                    value={gEst}
                    onChange={(e) => setGEst(e.target.value)}
                    className="w-full rounded-lg border border-hairline bg-canvas/70 px-2.5 py-1.5 text-xs text-ink"
                  />
                </label>
                <label className="space-y-1 text-xs text-ink-muted">
                  默认金币
                  <input
                    type="number"
                    min={0}
                    value={gPoints}
                    onChange={(e) => setGPoints(e.target.value)}
                    className="w-full rounded-lg border border-hairline bg-canvas/70 px-2.5 py-1.5 text-xs text-ink"
                  />
                </label>
              </div>
              <label className="space-y-1 text-xs text-ink-muted sm:col-span-2">
                可选一句话做法/背景（简单任务可留空）
                <input
                  value={gNotes}
                  onChange={(e) => setGNotes(e.target.value)}
                  placeholder="例如：用每日英语听力播客，太忙时可只做盲听+跟读 15m"
                  className="w-full rounded-lg border border-hairline bg-canvas/70 px-3 py-2 text-xs text-ink"
                />
              </label>
            </div>

            {/* Playbook Steps Builder */}
            <div className="space-y-2 rounded-xl border border-hairline bg-subtle/40 p-3">
              <div>
                <div className="text-xs font-semibold text-ink">
                  可成长的执行步骤清单（Playbook，可选）
                </div>
                <p className="text-[11px] text-ink-muted">
                  适合英语精听、论文阅读等有方法论的任务；背单词等简单任务留空即可。
                </p>
              </div>
              {gSteps.map((st, idx) => (
                <div key={st.id} className="flex items-center gap-1.5 text-xs">
                  <span className="w-4 text-ink-muted tabular-nums">{idx + 1}.</span>
                  <input
                    value={st.title}
                    onChange={(e) =>
                      setGSteps((prev) =>
                        prev.map((x) => (x.id === st.id ? { ...x, title: e.target.value } : x))
                      )
                    }
                    className="flex-1 rounded-md border border-hairline bg-surface px-2 py-1 text-ink"
                  />
                  <input
                    type="number"
                    placeholder="分钟"
                    value={st.estMinutes ?? ""}
                    onChange={(e) =>
                      setGSteps((prev) =>
                        prev.map((x) =>
                          x.id === st.id
                            ? { ...x, estMinutes: e.target.value ? Number(e.target.value) : null }
                            : x
                        )
                      )
                    }
                    className="w-14 rounded-md border border-hairline bg-surface px-1.5 py-1 text-ink tabular-nums"
                  />
                  <button
                    type="button"
                    onClick={() => setGSteps((prev) => prev.filter((x) => x.id !== st.id))}
                    className="p-1 text-ink-muted hover:text-dangerink"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
              <div className="flex items-center gap-1.5">
                <input
                  value={newStepTitle}
                  onChange={(e) => setNewStepTitle(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && newStepTitle.trim()) {
                      e.preventDefault();
                      setGSteps((prev) => [
                        ...prev,
                        {
                          id: `step-${Date.now()}`,
                          title: newStepTitle.trim(),
                          estMinutes: newStepMins ? Number(newStepMins) : null,
                          done: false
                        }
                      ]);
                      setNewStepTitle("");
                      setNewStepMins("");
                    }
                  }}
                  placeholder="输入步骤如「纯盲听」，回车添加..."
                  className="flex-1 rounded-md border border-hairline bg-surface px-2.5 py-1 text-xs text-ink"
                />
                <input
                  type="number"
                  value={newStepMins}
                  onChange={(e) => setNewStepMins(e.target.value)}
                  placeholder="分钟"
                  className="w-14 rounded-md border border-hairline bg-surface px-1.5 py-1 text-xs text-ink"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!newStepTitle.trim()) return;
                    setGSteps((prev) => [
                      ...prev,
                      {
                        id: `step-${Date.now()}`,
                        title: newStepTitle.trim(),
                        estMinutes: newStepMins ? Number(newStepMins) : null,
                        done: false
                      }
                    ]);
                    setNewStepTitle("");
                    setNewStepMins("");
                  }}
                  className="rounded-md bg-subtle px-2.5 py-1 text-xs text-ink hover:bg-hairline"
                >
                  添加
                </button>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setGoalModalOpen(false)}
                className="rounded-lg border border-hairline px-3.5 py-1.5 text-xs text-ink-muted hover:text-ink"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => void handleSaveGoal()}
                className="rounded-lg bg-sage px-4 py-1.5 text-xs font-medium text-white hover:opacity-90"
              >
                保存模板
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
