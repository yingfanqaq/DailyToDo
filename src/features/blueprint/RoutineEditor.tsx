import { useMemo, useState } from "react";
import { Plus, Trash2, X } from "lucide-react";
import { dataClient } from "../../api/tauriTransport";
import { useAppStore } from "../../stores/useAppStore";
import type { Cadence, Goal, PlaybookStep, RoutineSpec } from "../../types";
import { EFFORT_LABELS, emptySpec, normalizeSpec } from "../../utils/routine";

const WD = ["一", "二", "三", "四", "五", "六", "日"];
const field = "w-full rounded-row border border-hairline bg-canvas px-3 py-1.5 text-sm text-ink focus:border-sage focus:outline-none";
const label = "block text-xs text-ink-muted";

function numOrNull(v: string): number | null {
  const n = Number(v);
  return v.trim() === "" || Number.isNaN(n) || n <= 0 ? null : Math.round(n);
}

export function RoutineEditor({ goal, onClose, onSaved }: { goal: Goal | null; onClose: () => void; onSaved: () => Promise<void> }) {
  const { sections, goals, pushToast } = useAppStore();
  const [title, setTitle] = useState(goal?.title ?? "");
  const [sectionId, setSectionId] = useState(goal?.sectionId ?? sections[0]?.id ?? "");
  const [est, setEst] = useState(String(goal?.defaultEstMinutes ?? 30));
  const [points, setPoints] = useState(String(goal?.defaultPoints ?? 15));
  const [notes, setNotes] = useState(goal?.notes ?? "");
  const [steps, setSteps] = useState((goal?.playbookSteps ?? []).map((s) => s.title).join("\n"));
  const [spec, setSpec] = useState<RoutineSpec>(goal ? normalizeSpec(goal.spec) : emptySpec());
  const [deadline, setDeadline] = useState(goal?.deadlineDate ?? "");
  const [json, setJson] = useState<string | null>(null);
  const others = useMemo(() => goals.filter((g) => g.id !== goal?.id), [goals, goal]);

  const patch = (p: Partial<RoutineSpec>) => setSpec((s) => ({ ...s, ...p }));
  const setCadence = (c: Cadence) => patch({ cadence: c });

  const applyJson = () => {
    if (json === null) return;
    try {
      const parsed = JSON.parse(json);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error();
      const next = normalizeSpec(parsed);
      const cadence = next.cadence;
      if (!["daily", "weekdays", "weeklyBudget", "everyNDays", "flexible"].includes(cadence.type)
          || (cadence.type === "weekdays" && !Array.isArray(cadence.days))
          || ![next.variants, next.prompts, next.tags, next.substitutes, next.preferredWeekdays].every(Array.isArray)
          || (next.curriculum && (!Array.isArray(next.curriculum.items) || !Array.isArray(next.curriculum.doneKeys)))) {
        throw new Error();
      }
      setSpec(next);
      setJson(null);
    } catch {
      pushToast({ tone: "error", message: "JSON 格式或常规字段无效，表单保持不变" });
    }
  };

  const save = async () => {
    if (json !== null) {
      pushToast({ tone: "info", message: "请先应用或放弃高级 JSON 的修改" });
      return;
    }
    if (!title.trim()) {
      pushToast({ tone: "error", message: "给它起个名字吧" });
      return;
    }
    if (spec.cadence.type === "weeklyBudget" && !spec.weeklyBudgetMinutes) {
      pushToast({ tone: "error", message: "每周预算需要填每周分钟数" });
      return;
    }
    if (videoCourse && (!Number.isSafeInteger(Number(est)) || Number(est) < videoCount || Number(est) % videoCount !== 0)) {
      pushToast({ tone: "error", message: "请为每个视频填写正整数分钟数" });
      return;
    }
    const prevSteps = goal?.playbookSteps ?? [];
    const playbookSteps: PlaybookStep[] = steps
      .split("\n")
      .map((t) => t.trim())
      .filter(Boolean)
      .map((t, i) => ({ id: prevSteps.find((p) => p.title === t)?.id ?? `${Date.now()}-${i}`, title: t, estMinutes: prevSteps.find((p) => p.title === t)?.estMinutes ?? null, done: false }));
    try {
      await dataClient.upsertGoal({
        id: goal?.id,
        title: title.trim(),
        kind: "routine",
        sectionId,
        deadlineDate: deadline || null,
        defaultEstMinutes: Math.max(1, Number(est) || 30),
        defaultPoints: Math.max(0, Number(points) || 0),
        playbookSteps,
        notes,
        isArchived: false,
        spec
      });
      await onSaved();
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    }
  };

  const archive = async () => {
    if (!goal) return;
    try {
      await dataClient.upsertGoal({ ...goal, isArchived: true, spec: null });
      await onSaved();
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    }
  };

  const c = spec.cadence;
  const cur = spec.curriculum;
  const videoCourse = cur?.mode === "counter" && cur.counterParts > 0;
  const videoCount = Math.max(1, cur?.partsPerSession ?? 1);
  const videoMinutes = Math.floor(Number(est) / videoCount);
  const changeVideos = (count: number, minutes: number) => {
    if (!cur) return;
    const total = count * minutes;
    setEst(total ? String(total) : "");
    patch({
      curriculum: { ...cur, partsPerSession: count },
      ...(c.type === "weeklyBudget" && {
        sessionMinMinutes: minutes || null,
        sessionMaxMinutes: total || null
      })
    });
  };

  return (
    <div className="pt-safe pb-safe fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-3 sm:p-4" onClick={onClose}>
      <div className="hero-card flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-hairline px-5 py-3">
          <h2 className="font-serif text-lg font-bold text-ink">{goal ? "编辑常规计划" : "新常规计划"}</h2>
          <button type="button" aria-label="关闭" onClick={onClose} className="rounded-full p-1.5 text-ink-muted hover:bg-subtle">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
          <div className="grid gap-3 sm:grid-cols-[1fr_160px]">
            <label className={label}>
              名称
              <input value={title} onChange={(e) => setTitle(e.target.value)} className={field} placeholder="比如：BBC 六分钟英语 · 精听" />
            </label>
            <label className={label}>
              板块
              <select value={sectionId} onChange={(e) => setSectionId(e.target.value)} className={field}>
                {sections.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <fieldset disabled={json !== null} className="min-w-0 space-y-5 disabled:opacity-60">
          <fieldset className="space-y-2">
            <legend className="mb-1 text-sm font-semibold text-ink">节奏</legend>
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ["daily", "每天"],
                  ["weekdays", "指定星期"],
                  ["weeklyBudget", "每周预算"],
                  ["everyNDays", "每隔几天"],
                  ["flexible", "有空再做"]
                ] as const
              ).map(([k, v]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() =>
                    setCadence(
                      k === "weekdays" ? { type: "weekdays", days: [1, 2, 3, 4, 5] } : k === "everyNDays" ? { type: "everyNDays", min: 2, max: 3 } : ({ type: k } as Cadence)
                    )
                  }
                  className={`rounded-full px-3 py-1 text-xs ${c.type === k ? "bg-sage font-semibold text-white" : "bg-subtle text-ink-muted hover:text-ink"}`}
                >
                  {v}
                </button>
              ))}
            </div>
            {c.type === "weekdays" && (
              <div className="flex gap-1">
                {WD.map((w, i) => {
                  const d = i + 1;
                  const on = c.days.includes(d);
                  return (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setCadence({ type: "weekdays", days: on ? c.days.filter((x) => x !== d) : [...c.days, d].sort() })}
                      className={`h-8 w-8 rounded-full text-xs ${on ? "bg-sage-soft font-semibold text-sage" : "bg-subtle text-ink-muted"}`}
                    >
                      {w}
                    </button>
                  );
                })}
              </div>
            )}
            {c.type === "everyNDays" && (
              <div className="flex items-center gap-2 text-sm text-ink">
                每
                <input className="w-16 rounded-row border border-hairline bg-canvas px-2 py-1" value={c.min} onChange={(e) => setCadence({ ...c, min: Math.max(1, Number(e.target.value) || 1) })} />
                –
                <input className="w-16 rounded-row border border-hairline bg-canvas px-2 py-1" value={c.max} onChange={(e) => setCadence({ ...c, max: Math.max(c.min, Number(e.target.value) || c.min) })} />
                天一次（排成一个多日窗口任务）
              </div>
            )}
          </fieldset>

          {c.type === "weeklyBudget" ? (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <label className={label}>
                每周分钟
                <input className={field} value={spec.weeklyBudgetMinutes ?? ""} onChange={(e) => patch({ weeklyBudgetMinutes: numOrNull(e.target.value) })} />
              </label>
              <label className={label}>
                保底分钟
                <input className={field} value={spec.weeklyFloorMinutes ?? ""} placeholder="默认 25%" onChange={(e) => patch({ weeklyFloorMinutes: numOrNull(e.target.value) })} />
              </label>
              <label className={label}>
                单次最少
                <input className={field} value={spec.sessionMinMinutes ?? ""} onChange={(e) => patch({ sessionMinMinutes: numOrNull(e.target.value) })} />
              </label>
              <label className={label}>
                单次最多
                <input className={field} value={spec.sessionMaxMinutes ?? ""} onChange={(e) => patch({ sessionMaxMinutes: numOrNull(e.target.value) })} />
              </label>
              <div className="col-span-full">
                <span className={label}>偏好星期（不选=每天都行）</span>
                <div className="mt-1 flex gap-1">
                  {WD.map((w, i) => {
                    const d = i + 1;
                    const on = spec.preferredWeekdays.includes(d);
                    return (
                      <button
                        key={d}
                        type="button"
                        onClick={() => patch({ preferredWeekdays: on ? spec.preferredWeekdays.filter((x) => x !== d) : [...spec.preferredWeekdays, d].sort() })}
                        className={`h-8 w-8 rounded-full text-xs ${on ? "bg-sage-soft font-semibold text-sage" : "bg-subtle text-ink-muted"}`}
                      >
                        {w}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-3">
              <label className={label}>
                默认分钟
                <input className={field} value={est} onChange={(e) => setEst(e.target.value.replace(/[^\d]/g, ""))} />
              </label>
              <label className={label}>
                最少（忙时压缩到）
                <input className={field} value={spec.minMinutes ?? ""} onChange={(e) => patch({ minMinutes: numOrNull(e.target.value) })} />
              </label>
              <label className={label}>
                最多（有空时放宽到）
                <input className={field} value={spec.maxMinutes ?? ""} onChange={(e) => patch({ maxMinutes: numOrNull(e.target.value) })} />
              </label>
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-4">
            <label className={label}>
              费力程度
              <select className={field} value={spec.effort || 2} onChange={(e) => patch({ effort: Number(e.target.value) })}>
                {[1, 2, 3].map((n) => (
                  <option key={n} value={n}>
                    {EFFORT_LABELS[n]}
                  </option>
                ))}
              </select>
            </label>
            <label className={label}>
              优先级
              <select className={field} value={spec.priority || 3} onChange={(e) => patch({ priority: Number(e.target.value) })}>
                {[5, 4, 3, 2, 1].map((n) => (
                  <option key={n} value={n}>
                    {"★".repeat(n)}
                  </option>
                ))}
              </select>
            </label>
            <label className={label}>
              时段
              <select className={field} value={spec.slot === "fragment" ? "fragment" : "focus"} onChange={(e) => patch({ slot: e.target.value })}>
                <option value="focus">专注时间</option>
                <option value="fragment">碎片时间</option>
              </select>
            </label>
            <label className={label}>
              完成奖励金币
              <input className={field} value={points} onChange={(e) => setPoints(e.target.value.replace(/[^\d.]/g, ""))} />
            </label>
          </div>
          <p className="-mt-3 text-[11px] text-ink-muted">优先级 ≥ 4 的会被选为主线；「轻松」的任务如果超额而其他事落下，下周会被暂停或换成替代练习。</p>

          <label className={label}>
            步骤（一行一个）
            <textarea rows={3} className={field} value={steps} onChange={(e) => setSteps(e.target.value)} />
          </label>
          <label className={label}>
            说明
            <textarea rows={2} className={field} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </label>

          <div className="grid gap-3 rounded-row bg-subtle/50 p-3 sm:grid-cols-[auto_1fr_100px]">
            <label className="flex items-center gap-2 text-sm text-ink">
              <input type="checkbox" checked={spec.review.enabled} onChange={(e) => patch({ review: { ...spec.review, enabled: e.target.checked } })} />
              完成后进复习
            </label>
            <input className={field} placeholder="复习时做什么，比如：不看代码重写一遍" value={spec.review.hint} onChange={(e) => patch({ review: { ...spec.review, hint: e.target.value } })} />
            <input className={field} placeholder="分钟" value={spec.review.minutes ?? ""} onChange={(e) => patch({ review: { ...spec.review, minutes: numOrNull(e.target.value) } })} />
          </div>

          <div className="grid gap-3 sm:grid-cols-[1fr_100px]">
            <label className={label}>
              轻量版（累的时候换成它）
              <input
                className={field}
                value={spec.lite?.title ?? ""}
                placeholder="比如：纯音频盲听 1 期 + 跟读 2 句"
                onChange={(e) => patch({ lite: e.target.value ? { title: e.target.value, estMinutes: spec.lite?.estMinutes ?? 10, steps: spec.lite?.steps ?? [] } : null })}
              />
            </label>
            <label className={label}>
              分钟
              <input
                className={field}
                value={spec.lite?.estMinutes ?? ""}
                onChange={(e) => spec.lite && patch({ lite: { ...spec.lite, estMinutes: Number(e.target.value) || 10 } })}
              />
            </label>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-ink">提示词</span>
              <button type="button" onClick={() => patch({ prompts: [...spec.prompts, { label: "新提示词", content: "" }] })} className="inline-flex items-center gap-1 text-xs text-sage">
                <Plus className="h-3.5 w-3.5" />
                添加
              </button>
            </div>
            {spec.prompts.map((p, i) => (
              <div key={i} className="space-y-1 rounded-row border border-hairline p-2">
                <div className="flex gap-2">
                  <input className={field} value={p.label} onChange={(e) => patch({ prompts: spec.prompts.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)) })} />
                  <button type="button" aria-label="删除提示词" onClick={() => patch({ prompts: spec.prompts.filter((_, j) => j !== i) })} className="rounded-full p-1.5 text-ink-muted hover:text-dangerink">
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
                <textarea rows={4} className={`${field} font-mono text-xs`} value={p.content} onChange={(e) => patch({ prompts: spec.prompts.map((x, j) => (j === i ? { ...x, content: e.target.value } : x)) })} />
              </div>
            ))}
          </div>

          {others.length > 0 && (
            <label className={label}>
              替代练习（这项「轻松」任务被暂停时，时间换给它）
              <select
                className={field}
                value={spec.substitutes[0]?.goalId ?? ""}
                onChange={(e) => {
                  const g = others.find((o) => o.id === e.target.value);
                  patch({ substitutes: g ? [{ goalId: g.id, title: g.title, ratio: spec.substitutes[0]?.ratio ?? 0.7 }] : [] });
                }}
              >
                <option value="">不设置</option>
                {others.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.title}
                  </option>
                ))}
              </select>
            </label>
          )}

          {cur && (
            <div className="space-y-2 rounded-row bg-amberink-soft/40 p-3">
              <span className="text-sm font-semibold text-ink">课程进度</span>
              {videoCourse && (
                <div className="flex flex-wrap items-end gap-3">
                  <label className={label}>
                    每次视频数
                    <select aria-label="每次视频数" className={field} value={videoCount}
                      onChange={(e) => changeVideos(Number(e.target.value), videoMinutes)}>
                      {Array.from({ length: Math.min(cur.counterParts, 20) }, (_, i) =>
                        <option key={i + 1} value={i + 1}>{i + 1}</option>)}
                    </select>
                  </label>
                  <label className={`${label} w-28`}>
                    每个视频（分钟）
                    <input aria-label="每个视频分钟" className={field} inputMode="numeric" value={videoMinutes || ""}
                      onChange={(e) => changeVideos(videoCount, Number(e.target.value.replace(/[^\d]/g, "")))} />
                  </label>
                  <span className="pb-2 text-xs text-ink-muted">每次 {videoCount} 个视频，共 {Number(est)} 分钟</span>
                  {c.type === "weeklyBudget" && (
                    <p className="w-full text-xs text-ink-muted">调整视频数或时长时，单次最少和最多会同步为 1 个和 {videoCount} 个视频的时长。</p>
                  )}
                </div>
              )}
              {cur.mode === "counter" ? (
                <div className="flex flex-wrap items-center gap-2 text-sm text-ink">
                  下一次从第
                  <input
                    className="w-16 rounded-row border border-hairline bg-canvas px-2 py-1"
                    value={cur.counterNext}
                    onChange={(e) => patch({ curriculum: { ...cur, counterNext: Math.max(1, Number(e.target.value) || 1) } })}
                  />
                  {cur.counterParts > 0 && (
                    <>
                      课的第
                      <input
                        className="w-16 rounded-row border border-hairline bg-canvas px-2 py-1"
                        value={cur.counterPartNext}
                        onChange={(e) => patch({ curriculum: { ...cur, counterPartNext: Math.min(cur.counterParts, Math.max(1, Number(e.target.value) || 1)) } })}
                      />
                      个视频
                    </>
                  )}
                  {cur.counterParts === 0 && "课"}
                  开始
                </div>
              ) : cur.mode === "cycle" ? (
                <p className="text-xs text-ink-muted">按{cur.cycleUnit === "day" ? "天" : "周"}轮换：{cur.items.map((i) => i.title).join(" → ")}</p>
              ) : (
                <ul className="max-h-48 space-y-1 overflow-y-auto">
                  {cur.items.map((it) => {
                    const done = cur.doneKeys.includes(it.key);
                    return (
                      <li key={it.key}>
                        <label className="flex items-start gap-2 text-xs text-ink">
                          <input
                            type="checkbox"
                            checked={done}
                            onChange={() =>
                              patch({ curriculum: { ...cur, doneKeys: done ? cur.doneKeys.filter((k) => k !== it.key) : [...cur.doneKeys, it.key] } })
                            }
                          />
                          <span className={done ? "text-ink-muted line-through" : ""}>
                            {it.title}
                            {it.startDate && <span className="ml-1 text-ink-muted">（{it.startDate.slice(5)} 起）</span>}
                          </span>
                        </label>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <label className={label}>
              开始日期（可选）
              <input type="date" className={field} value={spec.startDate ?? ""} onChange={(e) => patch({ startDate: e.target.value || null })} />
            </label>
            <label className={label}>
              结束日期（临时计划）
              <input type="date" className={field} value={spec.endDate ?? ""} onChange={(e) => patch({ endDate: e.target.value || null })} />
            </label>
            {cur && cur.mode !== "cycle" && (
              <label className={label}>
                希望学完的日子（用来提醒进度）
                <input type="date" className={field} value={deadline} onChange={(e) => setDeadline(e.target.value)} />
              </label>
            )}
          </div>

          </fieldset>
          <details>
            <summary className="cursor-pointer text-xs text-ink-muted">高级：直接编辑 JSON（星期变体、课程条目等）</summary>
            <textarea rows={12} aria-label="高级 JSON" className={`${field} mt-2 font-mono text-[11px]`}
              value={json ?? JSON.stringify(spec, null, 2)} onChange={(e) => setJson(e.target.value)} />
          </details>
          {json !== null && (
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <span>正在编辑 JSON，应用后可继续修改表单。</span>
              <button type="button" onClick={applyJson} className="rounded-full bg-sage px-3 py-1.5 text-white">应用修改</button>
              <button type="button" onClick={() => setJson(null)} className="text-ink-muted">放弃 JSON 修改</button>
            </div>
          )}
        </div>
        <div className="flex items-center justify-between border-t border-hairline px-5 py-3">
          {goal ? (
            <button type="button" onClick={() => void archive()} className="text-xs text-ink-muted hover:text-dangerink">
              归档这个常规
            </button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="rounded-full px-4 py-1.5 text-sm text-ink-muted hover:bg-subtle">
              取消
            </button>
            <button type="button" onClick={() => void save()} className="rounded-full bg-sage px-5 py-1.5 text-sm font-semibold text-white">
              保存
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
