import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  BatteryLow,
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Gauge,
  FileCode2,
  Hourglass,
  ListChecks,
  Plus,
  RefreshCw,
  Sparkles,
  Umbrella
} from "lucide-react";
import { dataClient } from "../../api/tauriTransport";
import { DangoSkewer } from "../../components/DangoSkewer";
import { LiveClock } from "../../components/LiveClock";
import { DuoStage } from "../../components/duo/DuoStage";
import type { Line } from "../../components/duo/lines";
import { SpokenLine } from "../../components/duo/SpokenLine";
import { Mascot } from "../../components/Mascot";
import { EmptyPaper, MarkdownView, SectionDot } from "../../components/PaperUI";
import { useDismiss } from "../../hooks/useDismiss";
import { useMascotMood } from "../../hooks/useMascotMood";
import { useAppStore } from "../../stores/useAppStore";
import type { DraftItem, FeelingType, Section, TaskItem } from "../../types";
import { addDaysYmd, FEELING_META, formatMinutes } from "../../utils/format";
import { AskBar, focusAsk } from "../agent/AskBar";
import { ConfirmationCards } from "../agent/ConfirmationCards";
import { NudgeCard } from "../agent/NudgeCard";
import { MarkdownPlanPanel } from "./MarkdownPlanPanel";
import { TaskRow } from "./TaskRow";

interface TodayViewProps {
  mdModeToggleSignal: number;
}

const WEEKDAYS = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];

/** Minutes a task takes out of *this* day: multi-day windows count a share of what's left. */
export function dayShare(t: TaskItem, date: string): number {
  if (t.status !== "pending") return 0;
  const left = Math.max(0, t.estMinutes - (t.actualMinutes ?? 0));
  if (!t.dueDate) return left;
  const days = Math.max(1, Math.round((new Date(`${t.dueDate}T00:00:00`).getTime() - new Date(`${date}T00:00:00`).getTime()) / 86400000) + 1);
  return Math.ceil(left / days);
}

function dayTitle(ymd: string): { main: string; sub: string } {
  const d = new Date(`${ymd}T00:00:00`);
  return { main: `${d.getMonth() + 1}月${d.getDate()}日`, sub: WEEKDAYS[d.getDay()] };
}

export function TodayView({ mdModeToggleSignal }: TodayViewProps) {
  const {
    dayBundle,
    todayDate,
    settings,
    goals,
    refreshDay,
    initDay,
    setPlanDate,
    setActiveTab,
    pushToast,
    aiConfig
  } = useAppStore();
  const mood = useMascotMood();
  const [mdMode, setMdMode] = useState(false);
  const [adjustOpen, setAdjustOpen] = useState(false);
  const adjustRef = useRef<HTMLDivElement>(null);
  const closeAdjust = useCallback(() => setAdjustOpen(false), []);
  useDismiss(adjustRef, adjustOpen, closeAdjust);
  const [refreshingBrief, setRefreshingBrief] = useState(false);
  const girls = settings.companionStyle !== "mochi";
  const [line, setLine] = useState<Line | null>(null);

  useEffect(() => {
    if (mdModeToggleSignal > 0) setMdMode((v) => !v);
  }, [mdModeToggleSignal]);

  const tasks = useMemo(() => (dayBundle?.tasks ?? []).filter((t) => t.status === "pending" || t.status === "done"), [dayBundle]);
  const date = dayBundle?.planDate ?? todayDate;
  const lanes = useMemo(() => {
    const multi = tasks.filter((t) => t.dueDate && t.tier === "routine");
    const rest = tasks.filter((t) => !multi.includes(t));
    return {
      core: rest.filter((t) => t.tier === "core"),
      review: rest.filter((t) => t.tier === "review"),
      multi,
      routine: rest.filter((t) => t.tier === "routine"),
      bonus: rest.filter((t) => t.tier === "bonus")
    };
  }, [tasks]);

  if (!dayBundle) {
    return <div className="p-8 text-sm text-ink-muted">正在摆好今天的盘子…</div>;
  }

  const isToday = date === todayDate;
  const { main, sub } = dayTitle(date);
  const { focus: doneMinutes, fragment, review, bonus } = dayBundle.effort;
  const remaining = tasks.filter((t) => t.slot !== "fragment" && t.tier !== "bonus").reduce((s, t) => s + dayShare(t, date), 0);
  const focusPlanned = doneMinutes + remaining;
  const fragmentPlanned = fragment + tasks.filter((t) => t.slot === "fragment").reduce((s, t) => s + dayShare(t, date), 0);
  const reviewPlanned = review + tasks.filter((t) => t.tier === "review").reduce((s, t) => s + dayShare(t, date), 0);
  const capacity = dayBundle.capacityMinutes;
  const over = focusPlanned > capacity;
  const onChanged = () => refreshDay(date);

  const replan = async (energy?: string, capacityMinutes?: number) => {
    try {
      const res = await dataClient.applyDayPlan(date, energy, capacityMinutes);
      await refreshDay(date);
      setAdjustOpen(false);
      pushToast({ tone: "success", message: `重新排好了：新增 ${res.created}、调整 ${res.updated}、移除 ${res.removed}` });
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    }
  };

  const markWashout = async () => {
    try {
      const b = await dataClient.markDayDisruption(date, "今天临时有变", true, true);
      useAppStore.getState().setDayBundle(b);
      setAdjustOpen(false);
      pushToast({ tone: "info", message: "今天先休息，没完成的已挪到明天，不扣分 ☂️" });
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    }
  };

  const refreshBrief = async () => {
    if (!aiConfig.apiKey.trim()) {
      await initDay(date, true);
      return;
    }
    setRefreshingBrief(true);
    try {
      const brief = await dataClient.refreshBrief(date);
      const cur = useAppStore.getState().dayBundle;
      if (cur) useAppStore.getState().setDayBundle({ ...cur, brief });
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    } finally {
      setRefreshingBrief(false);
    }
  };

  const briefText =
    dayBundle.brief?.contentMd ??
    (tasks.length === 0 ? `这一天还空着。可以让${settings.mascotName}按常规计划排一下，或者直接写下想做的事。` : `今天一起加油～`);

  return (
    <div className="mx-auto max-w-4xl space-y-5 pb-12 md:pb-20">
      {/* ── Hero: mascot, brief, dango ── */}
      <section className="hero-card relative overflow-hidden px-5 py-5 md:px-7">
        <div className={`flex gap-4 ${girls ? "flex-col sm:flex-row sm:items-center" : "items-start"}`}>
          {girls ? (
            <DuoStage onSay={setLine} className="mx-auto w-48 shrink-0 sm:mx-0 md:w-56" />
          ) : (
            <div className="hidden shrink-0 sm:block">
              <motion.button
                type="button"
                aria-label={`跟${settings.mascotName}说话`}
                whileHover={{ rotate: [0, -4, 4, 0], transition: { duration: 0.5 } }}
                whileTap={{ scaleX: 1.12, scaleY: 0.84 }}
                transition={{ type: "spring", stiffness: 500, damping: 12 }}
                style={{ transformOrigin: "50% 100%" }}
                onClick={() => {
                  useAppStore.getState().pulseMood("happy");
                  focusAsk();
                }}
                className="block"
              >
                <Mascot mood={mood} size={112} />
              </motion.button>
            </div>
          )}
          <div className="w-full min-w-0 flex-1 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" aria-label="前一天" onClick={() => void setPlanDate(addDaysYmd(date, -1))} className="rounded-full p-1 text-ink-muted hover:bg-subtle hover:text-ink">
                <ChevronLeft className="h-5 w-5" />
              </button>
              <h1 className="font-serif text-3xl font-bold tracking-tight text-ink">{main}</h1>
              <span className="font-serif text-lg text-ink-muted">{sub}</span>
              <button type="button" aria-label="后一天" onClick={() => void setPlanDate(addDaysYmd(date, 1))} className="rounded-full p-1 text-ink-muted hover:bg-subtle hover:text-ink">
                <ChevronRight className="h-5 w-5" />
              </button>
              {!isToday && (
                <button type="button" onClick={() => void setPlanDate(todayDate)} className="rounded-full bg-sage-soft px-2.5 py-0.5 text-xs font-semibold text-sage">
                  回到今天
                </button>
              )}
              <LiveClock timezone={settings.timezone} compact onClick={() => setActiveTab("settings")} className="ml-auto md:hidden" />
            </div>
            {/* A spoken line takes the brief's place for a moment, without moving anything. */}
            <div className={`speech px-4 py-3 ${girls ? "min-h-[7rem]" : ""}`}>
              {line && (
                <motion.div key={line.ja} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="absolute inset-0 flex items-center px-4">
                  <SpokenLine line={line} />
                </motion.div>
              )}
              <div className={`transition-opacity duration-200 ${line ? "pointer-events-none opacity-0" : ""}`} aria-hidden={line !== null}>
                <MarkdownView content={briefText.replace(/\n/g, "  \n")} className="text-sm leading-relaxed" />
                <div className="mt-1 flex items-center gap-3 text-[11px] text-ink-muted">
                  <span>{dayBundle.brief?.source === "ai" ? `${settings.mascotName}写的` : "本地生成"}</span>
                  <button type="button" onClick={() => void refreshBrief()} className="inline-flex items-center gap-1 hover:text-ink" disabled={refreshingBrief}>
                    <RefreshCw className={`h-3 w-3 ${refreshingBrief ? "animate-spin" : ""}`} />
                    换一句
                  </button>
                </div>
              </div>
            </div>
          </div>
          <div className="hidden shrink-0 md:block">
            <DangoSkewer core={lanes.core} />
          </div>
        </div>

        {isToday && (
          <NudgeCard
            onLighten={() => void replan("low", 180)}
            onWrap={() => document.getElementById("evening-wrap")?.scrollIntoView({ behavior: "smooth", block: "center" })}
          />
        )}
        <div className="mt-4">
          <AskBar date={date} />
        </div>
      </section>

      <ConfirmationCards />

      {/* ── Load meter & day controls ── */}
      <section className="flex flex-wrap items-center gap-x-5 gap-y-3 px-1">
        <div className="min-w-[240px] flex-1">
          <div className="flex items-baseline justify-between text-xs text-ink-muted">
            <span>
              专注投入 <strong className={`font-round num ${over ? "text-dangerink" : "text-ink"}`}>{formatMinutes(doneMinutes)}</strong> / {formatMinutes(capacity)}
            </span>
            <span className="num">主线 {lanes.core.filter((t) => t.status === "done").length} / {lanes.core.length}</span>
          </div>
          <div className="relative mt-1.5 h-2.5 overflow-hidden rounded-full bg-subtle">
            <div className={`absolute inset-y-0 left-0 rounded-full transition-[width] duration-700 ease-out ${over ? "bg-dangerink/30" : "bg-sage/35"}`} style={{ width: `${Math.min(100, (focusPlanned / Math.max(capacity, 1)) * 100)}%` }} />
            <div className="absolute inset-y-0 left-0 rounded-full bg-sage transition-[width] duration-700 ease-out" style={{ width: `${Math.min(100, (doneMinutes / Math.max(capacity, 1)) * 100)}%` }} />
          </div>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-muted num">
            <span>已排 {formatMinutes(focusPlanned)}</span>
            <span>剩余 {formatMinutes(remaining)}</span>
            <span className={over ? "text-dangerink" : "text-sage"}>
              {over ? "超出" : "机动"} {formatMinutes(Math.abs(capacity - focusPlanned))}
            </span>
            <span className="text-lavender">含复习 {formatMinutes(review)} / {formatMinutes(reviewPlanned)}</span>
            <span className="text-ramune">另有碎片 {formatMinutes(fragment)} / {formatMinutes(fragmentPlanned)}</span>
            {bonus > 0 && <span>余力投入 {formatMinutes(bonus)}</span>}
          </div>
          {dayBundle.loadNote && (
            <p className="mt-2 flex items-start gap-1.5 text-xs leading-relaxed text-ink-muted">
              <Gauge className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amberink" />
              <span>{dayBundle.loadNote}</span>
            </p>
          )}
        </div>
        <div ref={adjustRef} className="relative flex items-center gap-1.5">
          <button
            type="button"
            aria-expanded={adjustOpen}
            onClick={() => setAdjustOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-full border border-hairline bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:bg-subtle"
          >
            <Umbrella className="h-3.5 w-3.5 text-terracotta" />
            调整今天
          </button>
          <button
            type="button"
            onClick={() => setMdMode((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium ${mdMode ? "border-sage bg-sage-soft text-ink" : "border-hairline bg-surface text-ink hover:bg-subtle"}`}
            title="Markdown 编辑（⌘E）"
          >
            {mdMode ? <ListChecks className="h-3.5 w-3.5" /> : <FileCode2 className="h-3.5 w-3.5" />}
            {mdMode ? "清单" : "Markdown"}
          </button>
          <AnimatePresence>
            {adjustOpen && (
              <motion.div
                initial={{ opacity: 0, y: -6, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, scale: 0.97 }}
                transition={{ duration: 0.14 }}
                style={{ transformOrigin: "top right" }}
                className="absolute right-0 top-9 z-30 w-60 rounded-panel border border-hairline bg-surface p-1.5 shadow-float"
              >
                <AdjustItem icon={Hourglass} title="今天只有 3 小时" hint="按 3 小时容量重排" onClick={() => void replan(undefined, 180)} />
                <AdjustItem icon={BatteryLow} title="轻量日 · 6 小时" hint="换成轻量版，优先保留重点" onClick={() => void replan("low", 360)} />
                <AdjustItem icon={CalendarDays} title="标准日 · 9 小时" hint="按周预算均衡安排" onClick={() => void replan("normal", 540)} />
                <AdjustItem icon={Sparkles} title="冲刺日 · 11 小时" hint="为论文和代码留出整块时间" onClick={() => void replan("high", 660)} />
                <AdjustItem icon={RefreshCw} title="按常规重新排" hint="恢复星期容量，保留已开始的任务" onClick={() => void replan("normal")} />
                <AdjustItem icon={Umbrella} title="今天泡汤了" hint="用豁免券，未完成的挪到明天" onClick={() => void markWashout()} />
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </section>

      {/* ── Yesterday leftovers ── */}
      {dayBundle.yesterdayPending.length > 0 && (
        <section className="paper-card space-y-2 border-amberink-fill/50 bg-amberink-soft/40 p-4">
          <h2 className="font-serif text-base font-bold text-ink">昨天还剩 {dayBundle.yesterdayPending.length} 件</h2>
          <p className="text-xs text-ink-muted">常规任务会自动重新安排；这些是你手动加的，决定一下去向就好。</p>
          {dayBundle.yesterdayPending.map((t) => (
            <div key={t.id} className="flex flex-wrap items-center justify-between gap-2 rounded-row bg-surface px-3 py-2 text-sm">
              <span className="text-ink">{t.title}</span>
              <div className="flex gap-1.5 text-xs">
                <LeftoverBtn label="移到今天" tone="bg-sage-soft text-sage" onClick={() => dataClient.deferOrDropTask(t.id, "move_to_date", todayDate, "昨日顺延")} after={onChanged} />
                <LeftoverBtn label="放回计划池" tone="bg-subtle text-ink" onClick={() => dataClient.deferOrDropTask(t.id, "return_to_pool", undefined, "昨日放回")} after={onChanged} />
                <LeftoverBtn label="放下" tone="bg-subtle text-ink-muted" onClick={() => dataClient.deferOrDropTask(t.id, "drop", undefined, "昨日放下")} after={onChanged} />
              </div>
            </div>
          ))}
        </section>
      )}

      {/* ── Tasks ── */}
      {mdMode ? (
        <MarkdownPlanPanel planDate={date} onApplied={onChanged} onSwitchToCards={() => setMdMode(false)} />
      ) : tasks.length === 0 ? (
        <EmptyPaper
          title="这一天还是空白的"
          subtitle={goals.some((g) => g.spec?.cadence?.type && g.spec.cadence.type !== "flexible") ? `按常规计划排一下，或者跟${settings.mascotName}说说想做什么。` : "先去「设置」一键载入你的备考计划，或在「蓝图」里建几个常规计划。"}
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <button type="button" onClick={() => void replan()} className="inline-flex items-center gap-1.5 rounded-full bg-sage px-4 py-2 text-xs font-semibold text-white">
                <CalendarDays className="h-3.5 w-3.5" />
                按常规排这一天
              </button>
              <button type="button" onClick={() => setMdMode(true)} className="inline-flex items-center gap-1.5 rounded-full border border-hairline bg-surface px-4 py-2 text-xs font-medium text-ink">
                <FileCode2 className="h-3.5 w-3.5" />
                直接写清单
              </button>
            </div>
          }
        />
      ) : (
        <div className="space-y-6">
          <Lane title="主线" hint="最重要的三件，串成一串团子" tasks={lanes.core} sections={dayBundle.sections} date={date} onChanged={onChanged} accent="text-terracotta" />
          <Lane
            title="复习"
            hint={dayBundle.reviewBacklog > 0 ? `还有 ${dayBundle.reviewBacklog} 张顺延到之后` : "完成过的内容，按间隔回来看看"}
            tasks={lanes.review}
            sections={dayBundle.sections}
            date={date}
            onChanged={onChanged}
            accent="text-lavender"
          />
          <Lane title="进行中的多日任务" hint="每天推进一点，做完就勾掉" tasks={lanes.multi} sections={dayBundle.sections} date={date} onChanged={onChanged} accent="text-amberink" />
          <SectionLanes tasks={lanes.routine} sections={dayBundle.sections} date={date} onChanged={onChanged} />
          <Lane title="余力" hint="有空再做，没做不扣分" tasks={lanes.bonus} sections={dayBundle.sections} date={date} onChanged={onChanged} accent="text-ink-muted" />
          {date >= todayDate && <DeferredLane items={dayBundle.deferredItems ?? []} sections={dayBundle.sections} date={date} onChanged={onChanged} />}
        </div>
      )}

      {/* ── Week budget strip ── */}
      {dayBundle.weekBudgets.length > 0 && (
        <section className="paper-card p-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-serif text-base font-bold text-ink">本周预算</h2>
            <button type="button" onClick={() => setActiveTab("blueprint")} className="text-xs text-sage hover:underline">
              在蓝图里调整
            </button>
          </div>
          <div className="grid gap-x-6 gap-y-2.5 sm:grid-cols-2">
            {dayBundle.weekBudgets.map((b) => {
              const pct = b.targetMinutes > 0 ? Math.max(0, (1 - b.remainingMinutes / b.targetMinutes) * 100) : 0;
              const overBy = b.actualMinutes - b.targetMinutes;
              return (
                <div key={b.goalId} title={b.reason}>
                  <div className="flex items-baseline justify-between gap-2 text-xs">
                    <span className="truncate text-ink">{b.title}</span>
                    <span className="shrink-0 font-round text-ink-muted num">
                      {b.status === "paused" || b.status === "substituted" ? "本周暂停" : b.unitProgress
                        ? `${b.unitProgress} · 投入 ${formatMinutes(b.actualMinutes)} · 剩 ${formatMinutes(b.remainingMinutes)}`
                        : `${formatMinutes(b.actualMinutes)} / ${formatMinutes(b.targetMinutes)}`}
                    </span>
                  </div>
                  <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-subtle">
                    <div className={`h-full rounded-full transition-[width] duration-700 ease-out ${overBy > 0 ? "bg-amberink-fill" : "bg-sage"}`} style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {isToday && <EveningWrap date={date} />}
    </div>
  );
}

function AdjustItem({ icon: Icon, title, hint, onClick }: { icon: typeof Hourglass; title: string; hint: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="flex w-full items-start gap-2.5 rounded-row px-2.5 py-2 text-left hover:bg-subtle">
      <Icon className="mt-0.5 h-4 w-4 text-ink-muted" />
      <span>
        <span className="block text-sm text-ink">{title}</span>
        <span className="block text-[11px] text-ink-muted">{hint}</span>
      </span>
    </button>
  );
}

function LeftoverBtn({ label, tone, onClick, after }: { label: string; tone: string; onClick: () => Promise<unknown>; after: () => Promise<void> }) {
  const pushToast = useAppStore((s) => s.pushToast);
  return (
    <button
      type="button"
      className={`rounded-full px-2.5 py-1 font-medium ${tone}`}
      onClick={() =>
        void onClick()
          .then(after)
          .catch((err) => pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) }))
      }
    >
      {label}
    </button>
  );
}

/** Finished rows sink to the end, after a moment to enjoy the tick. */
function useDoneLast(tasks: TaskItem[]): TaskItem[] {
  const doneKey = tasks.filter((t) => t.status === "done").map((t) => t.id).join();
  const [settled, setSettled] = useState(doneKey);
  useEffect(() => {
    const id = window.setTimeout(() => setSettled(doneKey), 700);
    return () => window.clearTimeout(id);
  }, [doneKey]);
  const sunk = settled.split(",");
  return [...tasks].sort((a, b) => Number(sunk.includes(a.id)) - Number(sunk.includes(b.id)));
}

function Lane({
  title,
  hint,
  tasks,
  sections,
  date,
  onChanged,
  accent
}: {
  title: string;
  hint: string;
  tasks: TaskItem[];
  sections: Section[];
  date: string;
  onChanged: () => Promise<void>;
  accent: string;
}) {
  const ordered = useDoneLast(tasks);
  if (tasks.length === 0) return null;
  const done = tasks.filter((t) => t.status === "done").length;
  return (
    <section>
      <div className="mb-2 flex items-baseline gap-2 px-1">
        <h2 className={`font-serif text-lg font-bold ${accent}`}>{title}</h2>
        <span className="font-round text-xs text-ink-muted num">
          {done}/{tasks.length}
        </span>
        <span className="text-xs text-ink-muted">{hint}</span>
      </div>
      <div className="space-y-1.5">
        {ordered.map((t) => (
          <TaskRow key={t.id} task={t} sections={sections} viewDate={date} order={ordered.map((o) => o.id).join()} onChanged={onChanged} />
        ))}
      </div>
    </section>
  );
}

/** Sessions the scheduler left out today. Collapsed: they're there if wanted, not a to-do list. */
function DeferredLane({ items, sections, date, onChanged }: { items: DraftItem[]; sections: Section[]; date: string; onChanged: () => Promise<void> }) {
  const pushToast = useAppStore((s) => s.pushToast);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  if (items.length === 0) return null;
  const total = items.reduce((sum, it) => sum + it.estMinutes, 0);
  const pull = async (it: DraftItem) => {
    setBusy(it.autoKey);
    try {
      await dataClient.pullDeferred(date, it.autoKey);
      await onChanged();
      pushToast({ tone: "success", message: `「${it.title}」排进今天了` });
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(null);
    }
  };
  return (
    <section>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="mb-2 flex w-full items-baseline gap-2 rounded-row px-1 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-sage"
      >
        <h2 className="font-serif text-lg font-bold text-ink-muted">今天先不排</h2>
        <span className="font-round text-xs text-ink-muted num">
          {items.length} 项 · {formatMinutes(total)}
        </span>
        <span className="text-xs text-ink-muted">今天装不下，想做就拉回来</span>
        <ChevronDown className={`ml-auto h-4 w-4 self-center text-ink-muted transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div className="paper-card divide-y divide-hairline/70 p-1.5">
          {items.map((it) => {
            const sec = sections.find((x) => x.id === it.sectionId);
            const stale = typeof it.meta?.staleDays === "number" ? it.meta.staleDays : null;
            return (
              <div key={it.autoKey} className="flex items-center gap-2.5 px-2.5 py-2">
                {sec && <SectionDot color={sec.color} size={8} />}
                <span className="min-w-0 flex-1 truncate text-sm text-ink">{it.title}</span>
                {stale !== null && <span className="shrink-0 rounded-full bg-amberink-soft px-2 py-0.5 text-[11px] text-amberink">{stale} 天没做</span>}
                <span className="shrink-0 font-round text-xs text-ink-muted num">{formatMinutes(it.estMinutes)}</span>
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => void pull(it)}
                  className="shrink-0 rounded-full bg-sage-soft px-2.5 py-1 text-xs font-medium text-sage hover:bg-sage hover:text-white disabled:opacity-50"
                >
                  {busy === it.autoKey ? "排进去…" : "拉回今天"}
                </button>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

function SectionLanes({ tasks, sections, date, onChanged }: { tasks: TaskItem[]; sections: Section[]; date: string; onChanged: () => Promise<void> }) {
  const { goals, pushToast, completeAnki, ankiBusy } = useAppStore();
  const ordered = useDoneLast(tasks);
  const [adding, setAdding] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  if (tasks.length === 0) return null;
  const ankiIds = new Set(goals.filter((g) => g.spec.tags.some((tag) => tag === "preset:anki_en" || tag === "preset:anki_jp")).map((g) => g.id));
  const anki = tasks.filter((t) => t.goalId && ankiIds.has(t.goalId));
  const ankiDone = anki.filter((t) => t.status === "done").length;
  const ankiPartial = ankiDone > 0 && ankiDone < anki.length;
  const separate = anki.length > 1 ? ordered.filter((t) => !anki.includes(t)) : ordered;
  const groups = sections
    .map((s) => ({ section: s, items: separate.filter((t) => t.sectionId === s.id) }))
    .filter((g) => g.items.length > 0);
  const orphan = separate.filter((t) => !sections.some((s) => s.id === t.sectionId));
  const add = async (section: Section) => {
    if (!title.trim()) return;
    try {
      await dataClient.upsertTask({
        planDate: date,
        sectionId: section.id,
        tier: "routine",
        title: title.trim(),
        estMinutes: section.defaultEstMinutes,
        points: section.defaultPoints,
        steps: []
      });
      setTitle("");
      setAdding(null);
      await onChanged();
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    }
  };
  return (
    <section>
      <div className="mb-2 flex items-baseline gap-2 px-1">
        <h2 className="font-serif text-lg font-bold text-sage">常规</h2>
        <span className="font-round text-xs text-ink-muted num">
          {tasks.filter((t) => t.status === "done").length}/{tasks.length}
        </span>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        {anki.length > 1 && (
          <div className="paper-card flex items-start gap-2 p-3 lg:col-span-2">
            <input type="checkbox" aria-label="完成英日 Anki" className="mt-1.5 h-4 w-4 accent-sage"
              checked={ankiDone === anki.length}
              disabled={ankiBusy}
              ref={(el) => { if (el) el.indeterminate = ankiPartial; }}
              aria-checked={ankiPartial ? "mixed" : ankiDone === anki.length}
              onChange={(e) => void completeAnki(anki, e.target.checked)} />
            <details className="min-w-0 flex-1">
              <summary className="cursor-pointer text-sm font-semibold text-ink">
                科研生词 → Anki · 英语 / 日语
                <span className="ml-2 text-xs font-normal text-ramune">
                  {ankiDone}/{anki.length} · 碎片 {formatMinutes(anki.reduce((s, t) => s + t.estMinutes, 0))}
                </span>
              </summary>
              {anki.map((task) => <TaskRow key={task.id} task={task} sections={sections} viewDate={date} compact onChanged={onChanged} />)}
            </details>
          </div>
        )}
        {groups.map(({ section, items }) => (
          <div key={section.id} className="paper-card p-3">
            <div className="mb-2 flex items-center justify-between px-1">
              <div className="flex items-center gap-2">
                <SectionDot color={section.color} size={9} />
                <h3 className="text-sm font-semibold text-ink">{section.name}</h3>
                <span className="font-round text-[11px] text-ink-muted num">
                  {items.filter((t) => t.status === "done").length}/{items.length}
                </span>
              </div>
              <button
                type="button"
                aria-label={`在${section.name}加一条`}
                onClick={() => {
                  setAdding((cur) => (cur === section.id ? null : section.id));
                  setTitle("");
                }}
                className="rounded-full p-1 text-ink-muted hover:bg-subtle hover:text-ink"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="space-y-1.5">
              {items.map((t) => (
                <TaskRow key={t.id} task={t} sections={sections} viewDate={date} compact order={items.map((o) => o.id).join()} onChanged={onChanged} />
              ))}
            </div>
            {adding === section.id && (
              <form
                className="mt-2 flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  void add(section);
                }}
              >
                <input
                  autoFocus
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={`在「${section.name}」加一条`}
                  className="min-w-0 flex-1 rounded-row border border-hairline bg-canvas px-3 py-1.5 text-sm focus:border-sage focus:outline-none"
                />
                <button type="submit" className="rounded-full bg-sage px-3 text-xs font-semibold text-white">
                  添加
                </button>
              </form>
            )}
          </div>
        ))}
        {orphan.length > 0 && (
          <div className="paper-card space-y-1.5 p-3">
            <h3 className="px-1 text-sm font-semibold text-ink">未分类</h3>
            {orphan.map((t) => (
              <TaskRow key={t.id} task={t} sections={sections} viewDate={date} compact onChanged={onChanged} />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

function EveningWrap({ date }: { date: string }) {
  const { dayBundle, refreshDay, pushToast, settings, aiConfig } = useAppStore();
  const [journal, setJournal] = useState("");
  const [loadedFor, setLoadedFor] = useState("");
  const [drafting, setDrafting] = useState(false);
  const [saved, setSaved] = useState(false);
  /** Typed but not saved yet. An AI draft doesn't count until the user edits or saves it. */
  const unsaved = useRef<string | null>(null);

  const flush = useCallback(async () => {
    const text = unsaved.current;
    if (text === null) return;
    unsaved.current = null;
    try {
      await dataClient.saveDailyJournal(date, text, false);
      setSaved(true);
    } catch (err) {
      unsaved.current ??= text;
      useAppStore.getState().pushToast({ tone: "error", message: `小结没存上：${err instanceof Error ? err.message : String(err)}` });
    }
  }, [date]);
  useEffect(() => {
    const id = window.setTimeout(() => void flush(), 1200);
    return () => window.clearTimeout(id);
  }, [journal, flush]);
  // Leaving the page (or the day) must not lose what was typed.
  useEffect(() => () => void flush(), [flush]);

  useEffect(() => {
    if (loadedFor === date) return;
    void dataClient
      .getDailyJournal(date)
      .then((j) => {
        if (unsaved.current === null) setJournal(j?.contentMd ?? "");
        setLoadedFor(date);
      })
      .catch(() => undefined);
  }, [date, loadedFor]);

  if (!dayBundle) return null;
  const feeling = dayBundle.dayPlan.feeling;

  const stamp = async (f: FeelingType) => {
    try {
      const next = feeling === f ? null : f;
      await dataClient.setDayFeeling(date, next, Boolean(next));
      await refreshDay(date);
      if (next) {
        pushToast({ tone: "success", message: `盖上了今天的印章：${FEELING_META[next].emoji} ${FEELING_META[next].label}` });
        if (settings.autoReflect && aiConfig.apiKey.trim()) {
          void flush()
            .then(() => dataClient.agentReflect())
            .then((run) => useAppStore.getState().announceMemories(run))
            .catch(() => undefined);
        }
      }
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    }
  };

  const draft = async () => {
    setDrafting(true);
    try {
      await flush();
      setJournal(await dataClient.aiDraftDailyJournal(date));
      setSaved(false);
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    } finally {
      setDrafting(false);
    }
  };

  const save = async () => {
    try {
      await dataClient.saveDailyJournal(date, journal, false);
      unsaved.current = null;
      setSaved(true);
      pushToast({ tone: "success", message: "今天的小结存好了" });
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    }
  };

  return (
    <section id="evening-wrap" className="paper-card space-y-4 p-5">
      <div>
        <h2 className="font-serif text-lg font-bold text-ink">收尾</h2>
        <p className="text-xs text-ink-muted">盖个体感印章：连续累的时候，{settings.mascotName}会自动减量、换轻量版。</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {(Object.keys(FEELING_META) as FeelingType[]).map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => void stamp(f)}
            className={`rounded-full border px-3 py-1.5 text-sm transition active:scale-95 ${feeling === f ? FEELING_META[f].toneClass + " font-semibold" : "border-hairline bg-surface text-ink-muted hover:bg-subtle"}`}
          >
            {FEELING_META[f].emoji} {FEELING_META[f].label}
          </button>
        ))}
      </div>
      <textarea
        value={journal}
        onChange={(e) => {
          unsaved.current = e.target.value;
          setSaved(false);
          setJournal(e.target.value);
        }}
        rows={4}
        placeholder="今天的收获与感想…"
        className="w-full rounded-row border border-hairline bg-canvas px-3 py-2 text-sm text-ink focus:border-sage focus:outline-none"
      />
      <div className="flex flex-wrap items-center justify-end gap-2">
        {saved && <span className="mr-auto text-xs text-ink-muted">已自动保存</span>}
        <button type="button" disabled={drafting} onClick={() => void draft()} className="rounded-full px-3 py-1.5 text-xs text-ink-muted hover:bg-subtle disabled:opacity-50">
          {drafting ? "写着呢…" : "让 AI 起个草稿"}
        </button>
        <button type="button" onClick={() => void save()} className="rounded-full bg-sage px-4 py-1.5 text-xs font-semibold text-white">
          保存小结
        </button>
      </div>
    </section>
  );
}
