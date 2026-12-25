import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Download, Pause, Pencil, Play, Plus, Wand2 } from "lucide-react";
import { dataClient } from "../../api/tauriTransport";
import { EmptyPaper, SectionDot } from "../../components/PaperUI";
import { useAppStore } from "../../stores/useAppStore";
import type { BudgetStatus, DayPlanDraft, Goal, RoutineForecast, RoutineHealth } from "../../types";
import { forecastBadge, forecastHeadline, forecastRequest } from "../../utils/forecast";
import { addDaysYmd, formatMinutes } from "../../utils/format";
import { cadenceLabel, curriculumProgress, durationLabel, normalizeSpec } from "../../utils/routine";
import { RoutineEditor } from "./RoutineEditor";
import { useImportPlan } from "./useImportPlan";

const STATUS: Record<string, { label: string; tone: string }> = {
  normal: { label: "正常", tone: "bg-subtle text-ink-muted" },
  reduced: { label: "超额抵扣", tone: "bg-amberink-soft text-amberink" },
  boosted: { label: "加量", tone: "bg-ramune-soft text-ramune" },
  paused: { label: "本周暂停", tone: "bg-lavender-soft text-lavender" },
  substituted: { label: "换成替代练习", tone: "bg-terracotta-soft text-terracotta" },
  projected: { label: "预估", tone: "bg-subtle text-ink-muted" }
};

function mondayOf(ymd: string): string {
  const d = new Date(`${ymd}T00:00:00`);
  const diff = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - diff);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function BlueprintView() {
  const { goals, sections, todayDate, pushToast, refreshBlueprint, refreshDay } = useAppStore();
  const [weekOf, setWeekOf] = useState(mondayOf(todayDate));
  const [budget, setBudget] = useState(useAppStore.getState().weekBudget);
  const [editing, setEditing] = useState<Goal | "new" | null>(null);
  const [health, setHealth] = useState<Record<string, RoutineHealth>>({});
  const [forecasts, setForecasts] = useState<RoutineForecast[]>([]);

  const loadBudget = async (d = weekOf) => {
    try {
      setBudget(await dataClient.weekBudget(d));
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    }
  };

  useEffect(() => {
    void refreshBlueprint();
  }, [refreshBlueprint]);
  useEffect(() => {
    dataClient
      .routineHealth()
      .then((list) => setHealth(Object.fromEntries(list.map((h) => [h.goalId, h]))))
      .catch(() => setHealth({}));
  }, [goals.length, todayDate]);
  useEffect(() => {
    dataClient.listForecasts().then(setForecasts).catch(() => setForecasts([]));
  }, [goals, todayDate]);
  useEffect(() => {
    void loadBudget(weekOf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [weekOf, goals.length]);

  const routines = useMemo(() => goals.map((g) => ({ ...g, spec: normalizeSpec(g.spec) })), [goals]);
  const bySection = sections
    .map((s) => ({ section: s, items: routines.filter((g) => g.sectionId === s.id) }))
    .filter((x) => x.items.length > 0);

  const importPlan = useImportPlan();

  const togglePause = async (g: Goal) => {
    const paused = g.spec.pausedUntil && g.spec.pausedUntil >= todayDate;
    try {
      await dataClient.pauseRoutine(g.id, paused ? null : addDaysYmd(todayDate, 6));
      await refreshBlueprint();
      await refreshDay();
      pushToast({ tone: "info", message: paused ? `恢复了「${g.title}」` : `「${g.title}」暂停一周` });
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6 pb-16">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-serif text-2xl font-bold text-ink">蓝图</h1>
          <p className="text-sm text-ink-muted">常规计划决定每天排什么；周预算会把多做的时间抵扣到下周，但不会扣到 0。</p>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={() => void importPlan()} className="inline-flex items-center gap-1.5 rounded-full border border-hairline bg-surface px-3 py-1.5 text-xs text-ink hover:bg-subtle">
            <Download className="h-3.5 w-3.5" />
            {routines.some((g) => g.spec.tags.some((t) => t.startsWith("preset:"))) ? "重新载入备考计划" : "载入我的备考计划"}
          </button>
          <button type="button" onClick={() => setEditing("new")} className="inline-flex items-center gap-1.5 rounded-full bg-sage px-3 py-1.5 text-xs font-semibold text-white">
            <Plus className="h-3.5 w-3.5" />
            新常规
          </button>
        </div>
      </header>

      <WeekBudgetPanel
        weekOf={weekOf}
        setWeekOf={setWeekOf}
        items={budget?.items ?? []}
        notes={budget?.notes ?? []}
        prev={budget?.prevWeekCompletion ?? null}
        onChanged={() => loadBudget()}
      />

      <ForecastPanel late={forecasts.filter((f) => f.status === "late")} />

      <PreviewPanel />

      <section className="space-y-5">
        <h2 className="px-1 font-serif text-lg font-bold text-ink">常规计划</h2>
        {bySection.length === 0 && (
          <EmptyPaper
            title="还没有常规计划"
            subtitle="点右上角「载入我的备考计划」，雅思 / N1 / 科研的整套安排会一次建好；或者自己新建一个。"
          />
        )}
        {bySection.map(({ section, items }) => (
          <div key={section.id} className="paper-card p-4">
            <div className="mb-3 flex items-center gap-2">
              <SectionDot color={section.color} size={10} />
              <h3 className="font-serif text-base font-bold text-ink">{section.name}</h3>
              <span className="text-xs text-ink-muted num">{items.length} 项</span>
            </div>
            <ul className="divide-y divide-hairline">
              {items.map((g) => {
                const paused = Boolean(g.spec.pausedUntil && g.spec.pausedUntil >= todayDate);
                const prog = curriculumProgress(g.spec.curriculum);
                return (
                  <li key={g.id} className={`flex flex-wrap items-start gap-3 py-2.5 ${paused ? "opacity-60" : ""}`}>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-ink">{g.title}</p>
                      <div className="mt-1 flex flex-wrap gap-1.5 text-[11px]">
                        <span className="rounded-full bg-sage-soft px-2 py-px text-sage">{cadenceLabel(g.spec)}</span>
                        <span className="rounded-full bg-subtle px-2 py-px text-ink-muted num">{durationLabel(g)}</span>
                        {g.spec.slot === "fragment" && <span className="rounded-full bg-ramune-soft px-2 py-px text-ramune">碎片时间</span>}
                        {g.spec.effort === 1 && <span className="rounded-full bg-lavender-soft px-2 py-px text-lavender">轻松输入</span>}
                        {g.spec.effort === 3 && <span className="rounded-full bg-terracotta-soft px-2 py-px text-terracotta">费脑</span>}
                        {prog && <span className="rounded-full bg-amberink-soft px-2 py-px text-amberink">{prog}</span>}
                        {g.spec.review.enabled && <span className="rounded-full bg-lavender-soft px-2 py-px text-lavender">会进复习</span>}
                        {g.spec.lite && <span className="rounded-full bg-subtle px-2 py-px text-ink-muted">有轻量版</span>}
                        {g.spec.prompts.length > 0 && <span className="rounded-full bg-subtle px-2 py-px text-ink-muted">{g.spec.prompts.length} 条提示词</span>}
                        {g.spec.substitutes.length > 0 && (
                          <span className="rounded-full bg-subtle px-2 py-px text-ink-muted">替代：{g.spec.substitutes.map((s) => s.title).join("、")}</span>
                        )}
                        {g.spec.startDate && g.spec.startDate > todayDate && (
                          <span className="rounded-full bg-lavender-soft px-2 py-px text-lavender">{g.spec.startDate.slice(5)} 起</span>
                        )}
                        {g.spec.endDate && <span className="rounded-full bg-subtle px-2 py-px text-ink-muted">到 {g.spec.endDate.slice(5)}</span>}
                        {paused && <span className="rounded-full bg-subtle px-2 py-px text-ink-muted">暂停到 {g.spec.pausedUntil?.slice(5)}</span>}
                        {!paused && <HealthBadge h={health[g.id]} />}
                        <ForecastBadge f={forecasts.find((f) => f.goalId === g.id)} today={todayDate} />
                      </div>
                    </div>
                    <div className="flex items-center gap-1">
                      <button type="button" title={paused ? "恢复" : "暂停一周"} onClick={() => void togglePause(g)} className="rounded-full p-1.5 text-ink-muted hover:bg-subtle hover:text-ink">
                        {paused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
                      </button>
                      <button type="button" title="编辑" onClick={() => setEditing(g)} className="rounded-full p-1.5 text-ink-muted hover:bg-subtle hover:text-ink">
                        <Pencil className="h-4 w-4" />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </section>

      {editing && (
        <RoutineEditor
          goal={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null);
            await refreshBlueprint();
            await loadBudget();
          }}
        />
      )}
    </div>
  );
}

function WeekBudgetPanel({
  weekOf,
  setWeekOf,
  items,
  notes,
  prev,
  onChanged
}: {
  weekOf: string;
  setWeekOf: (d: string) => void;
  items: BudgetStatus[];
  notes: string[];
  prev: number | null;
  onChanged: () => Promise<void>;
}) {
  const pushToast = useAppStore((s) => s.pushToast);
  const [edit, setEdit] = useState<string | null>(null);
  const [target, setTarget] = useState("");
  const [reason, setReason] = useState("");
  const end = addDaysYmd(weekOf, 6);

  const save = async (b: BudgetStatus) => {
    try {
      await dataClient.setWeekTarget(b.goalId, weekOf, Math.max(0, Number(target) || 0), reason.trim() || "手动调整");
      setEdit(null);
      await onChanged();
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    }
  };

  return (
    <section className="paper-card p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <button type="button" aria-label="上一周" onClick={() => setWeekOf(addDaysYmd(weekOf, -7))} className="rounded-full p-1 text-ink-muted hover:bg-subtle">
            <ChevronLeft className="h-4 w-4" />
          </button>
          <h2 className="font-serif text-lg font-bold text-ink">
            {weekOf.slice(5).replace("-", "/")} – {end.slice(5).replace("-", "/")} 周预算
          </h2>
          <button type="button" aria-label="下一周" onClick={() => setWeekOf(addDaysYmd(weekOf, 7))} className="rounded-full p-1 text-ink-muted hover:bg-subtle">
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
        {prev != null && <span className="text-xs text-ink-muted">上周整体完成率 {Math.round(prev * 100)}%</span>}
      </div>
      {items.length === 0 ? (
        <p className="text-sm text-ink-muted">这周没有按预算走的常规计划。</p>
      ) : (
        <ul className="space-y-3">
          {items.map((b) => {
            const pct = b.targetMinutes > 0 ? Math.max(0, (1 - b.remainingMinutes / b.targetMinutes) * 100) : 0;
            const st = STATUS[b.status] ?? STATUS.normal;
            return (
              <li key={b.goalId}>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="text-sm font-semibold text-ink">{b.title}</span>
                  <div className="flex items-center gap-2 text-xs">
                    <span className={`rounded-full px-2 py-px ${st.tone}`}>{st.label}</span>
                    <span className="font-round text-ink-muted num">
                      {b.unitProgress ? `${b.unitProgress} · 投入 ${formatMinutes(b.actualMinutes)} · 预算剩余 ${formatMinutes(b.remainingMinutes)}`
                        : `${formatMinutes(b.actualMinutes)} / ${formatMinutes(b.targetMinutes)}`}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setEdit(edit === b.goalId ? null : b.goalId);
                        setTarget(String(b.targetMinutes));
                        setReason("");
                      }}
                      className="text-sage hover:underline"
                    >
                      调整
                    </button>
                  </div>
                </div>
                <div className="relative mt-1.5 h-2 overflow-hidden rounded-full bg-subtle">
                  <div className={`h-full rounded-full ${b.actualMinutes > b.targetMinutes && b.targetMinutes > 0 ? "bg-amberink-fill" : "bg-sage"}`} style={{ width: `${pct}%` }} />
                </div>
                <p className="mt-1 text-[11px] text-ink-muted">
                  基础 {formatMinutes(b.baseMinutes)}，保底 {formatMinutes(b.floorMinutes)}
                  {b.carryInMinutes !== 0 && `，结转 ${b.carryInMinutes > 0 ? "+" : ""}${b.carryInMinutes} 分钟`}。{b.reason}
                  {b.decidedBy !== "system" && `（${b.decidedBy === "agent" ? "AI " : "你"}调整过）`}
                </p>
                {edit === b.goalId && (
                  <form
                    className="mt-2 flex flex-wrap items-center gap-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void save(b);
                    }}
                  >
                    <input
                      inputMode="numeric"
                      value={target}
                      onChange={(e) => setTarget(e.target.value.replace(/[^\d]/g, ""))}
                      className="w-24 rounded-row border border-hairline bg-canvas px-2 py-1 font-round text-sm num"
                      aria-label="本周目标分钟"
                    />
                    <span className="text-xs text-ink-muted">分钟</span>
                    <input
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      placeholder="理由（可选）"
                      className="min-w-[160px] flex-1 rounded-row border border-hairline bg-canvas px-2 py-1 text-sm"
                    />
                    <button type="submit" className="rounded-full bg-sage px-3 py-1 text-xs font-semibold text-white">
                      保存
                    </button>
                  </form>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {notes.length > 0 && (
        <div className="mt-4 rounded-row bg-lavender-soft/50 px-3 py-2 text-xs text-ink">
          {notes.map((n, i) => (
            <p key={i}>{n}</p>
          ))}
        </div>
      )}
    </section>
  );
}

function PreviewPanel() {
  const { todayDate, pushToast, refreshDay } = useAppStore();
  const [date, setDate] = useState(addDaysYmd(todayDate, 1));
  const [energy, setEnergy] = useState("");
  const [cap, setCap] = useState("");
  const [draft, setDraft] = useState<DayPlanDraft | null>(null);

  const preview = async () => {
    try {
      setDraft(await dataClient.previewDayPlan(date, energy || undefined, cap ? Number(cap) : undefined));
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    }
  };
  const apply = async () => {
    try {
      const r = await dataClient.applyDayPlan(date, energy || undefined, cap ? Number(cap) : undefined);
      setDraft(r.draft);
      await refreshDay();
      pushToast({ tone: "success", message: `已写入 ${date}：新增 ${r.created}、更新 ${r.updated}` });
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    }
  };

  return (
    <section className="paper-card p-5">
      <div className="flex flex-wrap items-end gap-3">
        <div className="mr-auto">
          <h2 className="font-serif text-lg font-bold text-ink">预演某一天</h2>
          <p className="text-xs text-ink-muted">看看排程引擎会怎么排、为什么这样排。</p>
        </div>
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="rounded-row border border-hairline bg-canvas px-2 py-1 text-sm" aria-label="日期" />
        <select value={energy} onChange={(e) => setEnergy(e.target.value)} className="rounded-row border border-hairline bg-canvas px-2 py-1 text-sm" aria-label="精力">
          <option value="">精力：自动判断</option>
          <option value="high">精力充沛</option>
          <option value="normal">正常</option>
          <option value="low">有点累</option>
        </select>
        <input
          inputMode="numeric"
          value={cap}
          onChange={(e) => setCap(e.target.value.replace(/[^\d]/g, ""))}
          placeholder="可用分钟"
          className="w-24 rounded-row border border-hairline bg-canvas px-2 py-1 text-sm"
          aria-label="可用分钟"
        />
        <button type="button" onClick={() => void preview()} className="inline-flex items-center gap-1 rounded-full bg-subtle px-3 py-1.5 text-xs font-semibold text-ink hover:bg-hairline">
          <Wand2 className="h-3.5 w-3.5" />
          预演
        </button>
      </div>
      {draft && (
        <div className="mt-4 space-y-3">
          <p className="text-xs text-ink-muted">
            专注 {formatMinutes(draft.focusMinutes)} / 容量 {formatMinutes(draft.capacityMinutes)}，碎片 {formatMinutes(draft.fragmentMinutes)}
            {draft.fixedFocusMinutes > 0 && `（其中已有安排 ${formatMinutes(draft.fixedFocusMinutes)}）`}
          </p>
          <ul className="divide-y divide-hairline">
            {draft.items.map((it) => (
              <li key={it.autoKey} className="flex items-start gap-3 py-2 text-sm">
                <span
                  className={`mt-0.5 shrink-0 rounded-full px-2 py-px text-[11px] ${
                    it.tier === "core" ? "bg-terracotta-soft text-terracotta" : it.tier === "review" ? "bg-lavender-soft text-lavender" : it.tier === "bonus" ? "bg-subtle text-ink-muted" : "bg-sage-soft text-sage"
                  }`}
                >
                  {it.tier === "core" ? "主线" : it.tier === "review" ? "复习" : it.tier === "bonus" ? "余力" : "常规"}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-ink">{it.title}</p>
                  <p className="text-[11px] text-ink-muted">{it.reason}</p>
                </div>
                <span className="shrink-0 font-round text-xs text-ink-muted num">{formatMinutes(it.estMinutes)}</span>
              </li>
            ))}
          </ul>
          {(draft.skipped.length > 0 || draft.notes.length > 0) && (
            <div className="space-y-0.5 rounded-row bg-subtle/60 px-3 py-2 text-[11px] text-ink-muted">
              {draft.notes.map((n, i) => (
                <p key={`n${i}`}>{n}</p>
              ))}
              {draft.skipped.map((n, i) => (
                <p key={`s${i}`}>{n}</p>
              ))}
            </div>
          )}
          <div className="flex justify-end">
            <button type="button" onClick={() => void apply()} className="rounded-full bg-sage px-4 py-1.5 text-xs font-semibold text-white">
              写入这一天
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

/** Courses that will miss their date, each with ways out to talk over. */
function ForecastPanel({ late }: { late: RoutineForecast[] }) {
  const canAsk = useAppStore((s) => Boolean(s.aiConfig.apiKey.trim()));
  const { sendToAgent, setActiveTab } = useAppStore();
  if (late.length === 0) return null;
  const ask = (text: string) => {
    setActiveTab("agent");
    void sendToAgent(text);
  };
  return (
    <section className="paper-card p-5">
      <h2 className="font-serif text-base font-bold text-ink">照现在的速度会赶不上</h2>
      <p className="text-xs text-ink-muted">{canAsk ? "点一个办法，先在对话里看看会挤掉什么，你同意了才改。" : "可以点右边的铅笔改期限、次数，或在课表里勾掉不学的。"}</p>
      <ul className="mt-3 divide-y divide-hairline">
        {late.map((f) => (
          <li key={f.goalId} className="py-2.5">
            <p className="text-sm text-ink">{forecastHeadline(f)}。</p>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {f.options.map((o) =>
                canAsk ? (
                  <button key={o} type="button" onClick={() => ask(forecastRequest(f, o))} className="rounded-full bg-subtle px-3 py-1 text-xs text-ink hover:bg-sage-soft">
                    {o}
                  </button>
                ) : (
                  <span key={o} className="rounded-full bg-subtle px-3 py-1 text-xs text-ink-muted">
                    {o}
                  </span>
                )
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function ForecastBadge({ f, today }: { f?: RoutineForecast; today: string }) {
  if (!f) return null;
  const tone = f.status === "late" ? "bg-terracotta-soft text-terracotta" : f.status === "tight" ? "bg-amberink-soft text-amberink" : "bg-subtle text-ink-muted";
  return (
    <span className={`rounded-full px-2 py-px num ${tone}`} title={f.known ? `最近该做 ${f.slots} 次，学完 ${f.units} 节` : "排过 5 次以后，改按你的实际速度算"}>
      {forecastBadge(f, today)}
      {f.status === "tight" && "，有点紧"}
    </span>
  );
}

/** Two-week track record: only shown when a routine keeps getting skipped. */
function HealthBadge({ h }: { h?: RoutineHealth }) {
  if (!h || h.status === "ok") return null;
  const stalled = h.status === "stalled";
  const text = stalled
    ? h.done === 0
      ? `两周排了 ${h.planned} 次，一次没做`
      : `连续 ${h.droppedStreak} 次没做`
    : `两周做了 ${h.done}/${h.planned} 次`;
  return (
    <span
      title="可以降频、改成碎片版、暂停一阵，或者在对话里说说怎么调"
      className={`rounded-full px-2 py-px ${stalled ? "bg-terracotta-soft text-terracotta" : "bg-amberink-soft text-amberink"}`}
    >
      {text}
    </span>
  );
}
