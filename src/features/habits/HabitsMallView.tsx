import { useEffect, useState } from "react";
import {
  Check,
  Coins,
  Gift,
  Layers,
  Minus,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  X,
  Zap
} from "lucide-react";
import { dataClient } from "../../api/tauriTransport";
import { EmptyPaper, PaperCard, StampBadge } from "../../components/PaperUI";
import { useAppStore } from "../../stores/useAppStore";
import type { AiHabitBatchResponse, HabitBundleItem, HabitGroup, RedemptionLog, RewardItem } from "../../types";
import { formatCoins, formatCoinsDelta, formatDateTimeShort } from "../../utils/format";

export function HabitsMallView() {
  const {
    settings,
    habitGroups,
    habitBundles,
    rewards,
    sections,
    coinBalance,
    todayDate,
    refreshHabitsAndMall,
    setCoinBalance,
    pushToast
  } = useAppStore();

  const [redemptions, setRedemptions] = useState<RedemptionLog[]>([]);

  // AI one-sentence habit batch log
  const [batchText, setBatchText] = useState("");
  const [batchLoading, setBatchLoading] = useState(false);
  const [batchResult, setBatchResult] = useState<AiHabitBatchResponse | null>(null);

  // Habit modal (supports counter & tiered)
  const [habitModalOpen, setHabitModalOpen] = useState(false);
  const [editingHabitId, setEditingHabitId] = useState<string | null>(null);
  const [hName, setHName] = useState("");
  const [hMode, setHMode] = useState<"counter" | "tiered">("counter");
  const [hSectionId, setHSectionId] = useState<string>("");
  const [hOptions, setHOptions] = useState<
    Array<{ id?: string; label: string; points: string; dailyLimit: string }>
  >([{ label: "完成 1 次", points: "10", dailyLimit: "" }]);

  // Bundle modal
  const [bundleModalOpen, setBundleModalOpen] = useState(false);
  const [bName, setBName] = useState("");
  const [bItems, setBItems] = useState<HabitBundleItem[]>([]);

  // Reward modal
  const [rewardModalOpen, setRewardModalOpen] = useState(false);
  const [editingRewardId, setEditingRewardId] = useState<string | null>(null);
  const [rName, setRName] = useState("");
  const [rCost, setRCost] = useState("10");
  const [rLimitType, setRLimitType] = useState<"unlimited" | "window">("unlimited");
  const [rWindowDays, setRWindowDays] = useState("7");
  const [rMaxRedeem, setRMaxRedeem] = useState("2");

  useEffect(() => {
    void dataClient
      .listRedemptions(30)
      .then(setRedemptions)
      .catch(() => undefined);
  }, []);

  const handleDelta = async (groupId: string, optionId: string, delta: number, label: string) => {
    try {
      const res = await dataClient.logHabitDelta(groupId, optionId, delta, todayDate);
      setCoinBalance(res.coinBalance);
      await refreshHabitsAndMall();
      if (delta > 0 && res.appliedDelta !== 0) {
        pushToast({
          tone: res.appliedDelta >= 0 ? "success" : "info",
          message: `${label} ${formatCoinsDelta(res.appliedDelta)} 金币`
        });
      }
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleRunBundle = async (name: string, items: HabitBundleItem[]) => {
    try {
      const [applied, newBal, okCount] = await dataClient.executeHabitBatch(
        items,
        todayDate,
        `一键组合：${name}`
      );
      setCoinBalance(newBal);
      await refreshHabitsAndMall();
      pushToast({
        tone: "success",
        message: `组合「${name}」已记录 ${okCount} 项（${formatCoinsDelta(applied)} 金币）`
      });
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleAiParseBatch = async () => {
    if (!batchText.trim()) return;
    setBatchLoading(true);
    try {
      const res = await dataClient.aiParseHabitBatch(batchText.trim());
      setBatchResult(res);
      if (res.matches.length === 0) {
        pushToast({ tone: "info", message: res.unmatchedNote ?? "未匹配到已有习惯" });
      }
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    } finally {
      setBatchLoading(false);
    }
  };

  const handleCommitAiBatch = async () => {
    if (!batchResult || batchResult.matches.length === 0) return;
    try {
      const items: HabitBundleItem[] = batchResult.matches.map((m) => ({
        groupId: m.groupId,
        optionId: m.optionId,
        count: m.count
      }));
      const [applied, newBal, cnt] = await dataClient.executeHabitBatch(items, todayDate, "AI 一句话补录");
      setCoinBalance(newBal);
      setBatchResult(null);
      setBatchText("");
      await refreshHabitsAndMall();
      pushToast({
        tone: "success",
        message: `已一键入账 ${cnt} 项习惯（${formatCoinsDelta(applied)} 金币）`
      });
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    }
  };

  const openNewHabit = () => {
    setEditingHabitId(null);
    setHName("");
    setHMode("counter");
    setHSectionId("");
    setHOptions([{ label: "完成 1 次", points: "10", dailyLimit: "" }]);
    setHabitModalOpen(true);
  };

  const openEditHabit = (g: HabitGroup) => {
    setEditingHabitId(g.id);
    setHName(g.name);
    setHMode(g.mode);
    setHSectionId(g.sectionId ?? "");
    setHOptions(
      g.options.map((o) => ({
        id: o.id,
        label: o.label,
        points: String(o.points),
        dailyLimit: o.dailyLimit ? String(o.dailyLimit) : ""
      }))
    );
    setHabitModalOpen(true);
  };

  const handleSaveHabit = async () => {
    if (!hName.trim()) return;
    try {
      await dataClient.upsertHabitGroup({
        id: editingHabitId ?? undefined,
        name: hName.trim(),
        mode: hMode,
        sectionId: hSectionId || null,
        options: hOptions
          .filter((o) => o.label.trim() || hMode === "counter")
          .map((o) => ({
            id: o.id,
            label: o.label.trim() || hName.trim(),
            points: Number(o.points) || 0,
            dailyLimit: o.dailyLimit ? Number(o.dailyLimit) : null
          }))
      });
      setHabitModalOpen(false);
      await refreshHabitsAndMall();
      pushToast({ tone: "success", message: editingHabitId ? "习惯已更新" : "已添加新习惯" });
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleSaveBundle = async () => {
    if (!bName.trim() || bItems.length === 0) return;
    try {
      await dataClient.upsertHabitBundle(undefined, bName.trim(), bItems);
      setBundleModalOpen(false);
      setBName("");
      setBItems([]);
      await refreshHabitsAndMall();
      pushToast({ tone: "success", message: "已创建习惯快捷组合" });
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    }
  };

  const openNewReward = () => {
    setEditingRewardId(null);
    setRName("");
    setRCost("10");
    setRLimitType("unlimited");
    setRWindowDays("7");
    setRMaxRedeem("2");
    setRewardModalOpen(true);
  };

  const openEditReward = (r: RewardItem) => {
    setEditingRewardId(r.id);
    setRName(r.name);
    setRCost(String(r.costPoints));
    setRLimitType(r.limitType);
    setRWindowDays(String(r.windowDays ?? 7));
    setRMaxRedeem(String(r.maxRedeemInWindow ?? 2));
    setRewardModalOpen(true);
  };

  const handleSaveReward = async () => {
    if (!rName.trim()) return;
    try {
      await dataClient.upsertReward({
        id: editingRewardId ?? undefined,
        name: rName.trim(),
        costPoints: Math.max(0, Number(rCost) || 0),
        limitType: rLimitType,
        windowDays: rLimitType === "window" ? Number(rWindowDays) || 7 : null,
        maxRedeemInWindow: rLimitType === "window" ? Number(rMaxRedeem) || 1 : null
      });
      setRewardModalOpen(false);
      await refreshHabitsAndMall();
      pushToast({ tone: "success", message: editingRewardId ? "奖励已更新" : "已上架新奖励" });
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleRedeem = async (r: RewardItem) => {
    try {
      const [log, newBal] = await dataClient.redeemReward(r.id);
      setCoinBalance(newBal);
      setRedemptions((prev) => [log, ...prev]);
      await refreshHabitsAndMall();
      pushToast({ tone: "success", message: `🎟️ 已兑换「${r.name}」（-${formatCoins(r.costPoints)} 金币），好好享受！` });
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-5 pb-12">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-medium tracking-wide text-ink-muted uppercase">
            HABITS & REWARDS MALL
          </p>
          <h2 className="mt-0.5 font-serif text-2xl font-bold text-ink">习惯贴纸板 & 积分商城</h2>
        </div>
        <div className="flex items-center gap-2">
          <StampBadge tone="amber" className="px-3 py-1 text-sm">
            <Coins className="h-4 w-4" />
            可用金币 <strong className="tabular-nums">{formatCoins(coinBalance)}</strong>（永不破零）
          </StampBadge>
        </div>
      </div>

      {/* One-sentence AI Batch Habit Logger */}
      <PaperCard className="space-y-2.5 border-sage/30">
        <div className="flex items-center gap-2 text-xs font-medium text-ink">
          <Sparkles className="h-4 w-4 text-sage" />
          <span>一句话批量补录习惯（连做完好几项不用狂点！）</span>
        </div>
        <div className="flex flex-wrap gap-2">
          <input
            value={batchText}
            onChange={(e) => setBatchText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void handleAiParseBatch();
              }
            }}
            placeholder="例如：刚练了3组腿、2组手、5次开合跳，喝了2杯水，还看了一集生肉动漫..."
            className="flex-1 min-w-[240px] rounded-xl border border-hairline bg-canvas/70 px-3.5 py-2 text-sm text-ink focus:border-sage focus:outline-none"
          />
          <button
            type="button"
            disabled={batchLoading}
            onClick={() => void handleAiParseBatch()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-sage px-4 py-2 text-xs font-medium text-white hover:opacity-90 disabled:opacity-50"
          >
            <Zap className="h-3.5 w-3.5" />
            {batchLoading ? "识别中..." : "AI 识别入账"}
          </button>
        </div>

        {batchResult && batchResult.matches.length > 0 && (
          <div className="rounded-xl border border-sage/35 bg-sage-soft/45 p-3 space-y-2">
            <div className="flex flex-wrap gap-2">
              {batchResult.matches.map((m, idx) => (
                <div
                  key={`${m.optionId}-${idx}`}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-hairline bg-surface px-2.5 py-1 text-xs"
                >
                  <span className="font-medium text-ink">
                    {m.groupName}
                    {m.optionLabel !== m.groupName ? `·${m.optionLabel}` : ""} ×{m.count}
                  </span>
                  <span className={m.pointsDelta >= 0 ? "text-sage" : "text-dangerink"}>
                    {formatCoinsDelta(m.pointsDelta)}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setBatchResult((prev) =>
                        prev
                          ? { ...prev, matches: prev.matches.filter((_, i) => i !== idx) }
                          : null
                      )
                    }
                    className="text-ink-muted hover:text-dangerink"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
            {batchResult.unmatchedNote && (
              <p className="text-[11px] text-ink-muted">未匹配说明：{batchResult.unmatchedNote}</p>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setBatchResult(null)}
                className="rounded-lg border border-hairline bg-surface px-3 py-1 text-xs text-ink-muted"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => void handleCommitAiBatch()}
                className="inline-flex items-center gap-1 rounded-lg bg-sage px-3.5 py-1 text-xs font-medium text-white"
              >
                <Check className="h-3.5 w-3.5" />
                确认全部入账
              </button>
            </div>
          </div>
        )}
      </PaperCard>

      <div className="grid gap-5 lg:grid-cols-12">
        {/* Left 7 cols: Habits & Bundles */}
        <div className="space-y-4 lg:col-span-7">
          {/* Quick Bundles */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 text-xs font-medium text-ink-muted">
                <Layers className="h-3.5 w-3.5" />
                一键组合：
              </span>
              {habitBundles.map((b) => (
                <div
                  key={b.id}
                  className="inline-flex items-center overflow-hidden rounded-full border border-terracotta/35 bg-terracotta-soft/60 text-xs"
                >
                  <button
                    type="button"
                    onClick={() => void handleRunBundle(b.name, b.items)}
                    className="px-3 py-1 font-medium text-terracotta hover:bg-terracotta hover:text-white"
                  >
                    ⚡ {b.name}
                  </button>
                  <button
                    type="button"
                    onClick={() => void dataClient.deleteHabitBundle(b.id).then(refreshHabitsAndMall)}
                    className="px-1.5 py-1 text-terracotta/70 hover:text-dangerink"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              ))}
              <button
                type="button"
                onClick={() => {
                  setBName("");
                  setBItems([]);
                  setBundleModalOpen(true);
                }}
                className="rounded-full border border-dashed border-hairline px-2.5 py-1 text-xs text-ink-muted hover:border-terracotta hover:text-ink"
              >
                + 新建组合
              </button>
            </div>

            <button
              type="button"
              onClick={openNewHabit}
              className="inline-flex items-center gap-1 rounded-xl bg-sage px-3 py-1.5 text-xs font-medium text-white hover:opacity-90"
            >
              <Plus className="h-3.5 w-3.5" />
              新习惯
            </button>
          </div>

          {habitGroups.length === 0 ? (
            <EmptyPaper
              title="还没有习惯贴纸"
              subtitle="把随手发生的微行为（喝水、锻炼、看生肉、睡眠档位、刷手机提醒）放这里，单点 +1 无弹窗！"
              action={
                <button
                  type="button"
                  onClick={openNewHabit}
                  className="rounded-xl bg-sage px-4 py-2 text-xs font-medium text-white"
                >
                  添加第一个习惯
                </button>
              }
            />
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {habitGroups.map((g) => (
                <PaperCard key={g.id} className="group flex flex-col justify-between gap-2.5 p-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h4 className="font-medium text-sm text-ink leading-snug">{g.name}</h4>
                      {g.mode === "tiered" && (
                        <span className="text-[11px] text-ink-muted">互斥多档（今日单选，点错可切）</span>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
                      <button
                        type="button"
                        onClick={() => openEditHabit(g)}
                        className="rounded p-1 text-ink-muted hover:bg-subtle hover:text-ink"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void dataClient.deleteHabitGroup(g.id).then(refreshHabitsAndMall)}
                        className="rounded p-1 text-ink-muted hover:bg-dangerink-soft hover:text-dangerink"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {g.mode === "tiered" ? (
                    <div className="flex flex-wrap gap-1.5">
                      {g.options.map((opt) => {
                        const active = opt.todayCount > 0;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() =>
                              void handleDelta(g.id, opt.id, active ? -1 : 1, `${g.name}·${opt.label}`)
                            }
                            className={`rounded-lg border px-2.5 py-1.5 text-xs transition-all ${
                              active
                                ? opt.points >= 0
                                  ? "border-sage bg-sage text-white font-medium"
                                  : "border-dangerink bg-dangerink text-white font-medium"
                                : "border-hairline bg-canvas/70 text-ink hover:border-terracotta/50"
                            }`}
                          >
                            {opt.label}{" "}
                            <span className="opacity-80 tabular-nums">
                              ({formatCoinsDelta(opt.points)})
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      {g.options.map((opt) => (
                        <div
                          key={opt.id}
                          className="flex items-center justify-between gap-2 rounded-lg bg-canvas/70 px-2.5 py-1.5"
                        >
                          <div className="text-xs">
                            <span
                              className={`font-medium tabular-nums ${
                                opt.points >= 0 ? "text-amberink" : "text-dangerink"
                              }`}
                            >
                              {formatCoinsDelta(opt.points)} 金币
                            </span>
                            {opt.dailyLimit && (
                              <span className="ml-1.5 text-[11px] text-ink-muted tabular-nums">
                                上限 {opt.dailyLimit}/天
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={opt.todayCount <= 0}
                              onClick={() => void handleDelta(g.id, opt.id, -1, g.name)}
                              className="flex h-7 w-7 items-center justify-center rounded-lg border border-hairline bg-surface text-ink-muted hover:text-ink disabled:opacity-35"
                            >
                              <Minus className="h-3.5 w-3.5" />
                            </button>
                            <span className="w-7 text-center text-sm font-semibold text-ink tabular-nums">
                              {opt.todayCount}
                            </span>
                            <button
                              type="button"
                              onClick={() => void handleDelta(g.id, opt.id, 1, g.name)}
                              className={`flex h-7 w-7 items-center justify-center rounded-lg text-white transition-transform active:scale-95 ${
                                opt.points >= 0 ? "bg-sage" : "bg-dangerink"
                              }`}
                            >
                              <Plus className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </PaperCard>
              ))}
            </div>
          )}
        </div>

        {/* Right 5 cols: Points Mall */}
        <div className="space-y-4 lg:col-span-5">
          <PaperCard className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-1.5 font-serif text-base font-semibold text-ink">
                <Gift className="h-4 w-4 text-amberink" />
                积分奖励商城
              </h3>
              <button
                type="button"
                onClick={openNewReward}
                className="inline-flex items-center gap-1 rounded-lg border border-hairline bg-surface px-2.5 py-1 text-xs text-ink hover:bg-subtle"
              >
                <Plus className="h-3.5 w-3.5" />
                上架奖励
              </button>
            </div>

            {rewards.length === 0 ? (
              <div className="rounded-xl border border-dashed border-hairline px-4 py-6 text-center text-xs text-ink-muted">
                上架你喜欢的放松奖励（一集动画、五话漫画、一把游戏），赚够金币堂堂正正兑换。
              </div>
            ) : (
              <div className="space-y-2">
                {rewards.map((r) => {
                  const canAfford = coinBalance + 1e-6 >= r.costPoints;
                  const limitedOut =
                    r.limitType === "window" &&
                    r.maxRedeemInWindow !== null &&
                    r.redeemedInWindow >= r.maxRedeemInWindow;
                  return (
                    <div
                      key={r.id}
                      className="group flex items-center justify-between gap-2 rounded-xl border border-hairline bg-canvas/60 px-3 py-2.5"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-ink truncate">{r.name}</div>
                        <div className="flex items-center gap-2 text-xs text-ink-muted tabular-nums">
                          <span className="text-amberink font-medium">{formatCoins(r.costPoints)} 金币</span>
                          {r.limitType === "window" && (
                            <span>
                              {r.windowDays}天内 {r.redeemedInWindow}/{r.maxRedeemInWindow} 次
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEditReward(r)}
                          className="rounded p-1 text-ink-muted opacity-0 hover:bg-subtle group-hover:opacity-100"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void dataClient.deleteReward(r.id).then(refreshHabitsAndMall)}
                          className="rounded p-1 text-ink-muted opacity-0 hover:bg-dangerink-soft hover:text-dangerink group-hover:opacity-100"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={!canAfford || limitedOut}
                          onClick={() => void handleRedeem(r)}
                          className="rounded-lg bg-amberink px-3 py-1 text-xs font-medium text-white hover:opacity-90 disabled:opacity-40"
                        >
                          {limitedOut ? "已达上限" : "兑换"}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {redemptions.length > 0 && (
              <div className="border-t border-hairline pt-3 space-y-1.5">
                <div className="text-xs font-medium text-ink-muted">最近兑换印章</div>
                <div className="max-h-48 space-y-1 overflow-y-auto pr-1">
                  {redemptions.slice(0, 15).map((log) => (
                    <div
                      key={log.id}
                      className="flex items-center justify-between text-xs text-ink-muted"
                    >
                      <span className="truncate text-ink">🎟️ {log.rewardNameSnapshot}</span>
                      <span className="shrink-0 tabular-nums">
                        -{formatCoins(log.costPoints)} · {formatDateTimeShort(log.redeemedAt, settings.timezone)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </PaperCard>
        </div>
      </div>

      {/* Add/Edit Habit Modal */}
      {habitModalOpen && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
          onClick={() => setHabitModalOpen(false)}
        >
          <div
            className="paper-card w-full max-w-md space-y-3.5 p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="font-serif text-base font-semibold text-ink">
                {editingHabitId ? "编辑习惯" : "添加新习惯"}
              </h3>
              <button type="button" onClick={() => setHabitModalOpen(false)} className="text-ink-muted">
                <X className="h-4 w-4" />
              </button>
            </div>

            <label className="block space-y-1 text-xs text-ink-muted">
              习惯名称
              <input
                value={hName}
                onChange={(e) => setHName(e.target.value)}
                placeholder="例如：喝水 / 开合跳 / 睡眠时间"
                className="w-full rounded-lg border border-hairline bg-canvas/70 px-3 py-2 text-sm text-ink"
              />
            </label>

            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1 text-xs text-ink-muted">
                打卡形式
                <select
                  value={hMode}
                  onChange={(e) => {
                    const m = e.target.value as "counter" | "tiered";
                    setHMode(m);
                    if (m === "tiered" && hOptions.length < 2) {
                      setHOptions([
                        { label: "12点前睡", points: "100", dailyLimit: "" },
                        { label: "1点前睡", points: "40", dailyLimit: "" },
                        { label: "3点后睡", points: "-50", dailyLimit: "" }
                      ]);
                    } else if (m === "counter" && hOptions.length > 1) {
                      setHOptions([hOptions[0]]);
                    }
                  }}
                  className="w-full rounded-lg border border-hairline bg-canvas/70 px-2.5 py-2 text-xs text-ink"
                >
                  <option value="counter">普通计数（+/- 步进）</option>
                  <option value="tiered">互斥多档（如睡眠档位）</option>
                </select>
              </label>
              <label className="space-y-1 text-xs text-ink-muted">
                归属板块（可选）
                <select
                  value={hSectionId}
                  onChange={(e) => setHSectionId(e.target.value)}
                  className="w-full rounded-lg border border-hairline bg-canvas/70 px-2.5 py-2 text-xs text-ink"
                >
                  <option value="">不归属特定板块</option>
                  {sections.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="space-y-2 rounded-xl border border-hairline bg-subtle/40 p-3">
              <div className="text-xs font-medium text-ink">
                {hMode === "tiered" ? "档位列表（可填负数作轻扣提醒）" : "分值与每日上限"}
              </div>
              {hOptions.map((opt, idx) => (
                <div key={idx} className="flex items-center gap-1.5 text-xs">
                  {hMode === "tiered" && (
                    <input
                      value={opt.label}
                      onChange={(e) =>
                        setHOptions((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, label: e.target.value } : x))
                        )
                      }
                      placeholder="档位名"
                      className="flex-1 rounded border border-hairline bg-surface px-2 py-1 text-ink"
                    />
                  )}
                  <input
                    type="number"
                    step="0.5"
                    value={opt.points}
                    onChange={(e) =>
                      setHOptions((prev) =>
                        prev.map((x, i) => (i === idx ? { ...x, points: e.target.value } : x))
                      )
                    }
                    placeholder="金币"
                    className="w-20 rounded border border-hairline bg-surface px-2 py-1 text-ink"
                  />
                  {hMode === "counter" && (
                    <input
                      type="number"
                      min={1}
                      value={opt.dailyLimit}
                      onChange={(e) =>
                        setHOptions((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, dailyLimit: e.target.value } : x))
                        )
                      }
                      placeholder="每日上限(可空)"
                      className="flex-1 rounded border border-hairline bg-surface px-2 py-1 text-ink"
                    />
                  )}
                  {hMode === "tiered" && hOptions.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setHOptions((prev) => prev.filter((_, i) => i !== idx))}
                      className="text-ink-muted hover:text-dangerink"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              ))}
              {hMode === "tiered" && (
                <button
                  type="button"
                  onClick={() =>
                    setHOptions((prev) => [...prev, { label: "", points: "10", dailyLimit: "" }])
                  }
                  className="text-xs text-sage hover:underline"
                >
                  + 增加一个档位
                </button>
              )}
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setHabitModalOpen(false)}
                className="rounded-lg border border-hairline px-3 py-1.5 text-xs text-ink-muted"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => void handleSaveHabit()}
                className="rounded-lg bg-sage px-4 py-1.5 text-xs font-medium text-white"
              >
                保存
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bundle Modal */}
      {bundleModalOpen && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
          onClick={() => setBundleModalOpen(false)}
        >
          <div
            className="paper-card w-full max-w-md space-y-3 p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="font-serif text-base font-semibold text-ink">新建一键组合打卡</h3>
            <input
              value={bName}
              onChange={(e) => setBName(e.target.value)}
              placeholder="组合名称，如：晚间锻炼套餐"
              className="w-full rounded-lg border border-hairline bg-canvas/70 px-3 py-2 text-sm text-ink"
            />
            <div className="max-h-56 space-y-1.5 overflow-y-auto">
              {habitGroups.map((g) => {
                const opt = g.options[0];
                if (!opt) return null;
                const existing = bItems.find((i) => i.optionId === opt.id);
                return (
                  <div
                    key={g.id}
                    className="flex items-center justify-between rounded-lg border border-hairline bg-canvas/50 px-3 py-1.5 text-xs"
                  >
                    <span className="text-ink">{g.name}</span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          setBItems((prev) => {
                            const cur = prev.find((x) => x.optionId === opt.id);
                            if (!cur) return prev;
                            if (cur.count <= 1) return prev.filter((x) => x.optionId !== opt.id);
                            return prev.map((x) =>
                              x.optionId === opt.id ? { ...x, count: x.count - 1 } : x
                            );
                          })
                        }
                        className="rounded border border-hairline px-1.5 py-0.5"
                      >
                        -
                      </button>
                      <span className="w-5 text-center tabular-nums">{existing?.count ?? 0}</span>
                      <button
                        type="button"
                        onClick={() =>
                          setBItems((prev) => {
                            const cur = prev.find((x) => x.optionId === opt.id);
                            if (!cur) return [...prev, { groupId: g.id, optionId: opt.id, count: 1 }];
                            return prev.map((x) =>
                              x.optionId === opt.id ? { ...x, count: x.count + 1 } : x
                            );
                          })
                        }
                        className="rounded border border-hairline px-1.5 py-0.5"
                      >
                        +
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setBundleModalOpen(false)}
                className="rounded-lg border border-hairline px-3 py-1.5 text-xs text-ink-muted"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => void handleSaveBundle()}
                className="rounded-lg bg-terracotta px-4 py-1.5 text-xs font-medium text-white"
              >
                创建组合
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Reward Modal */}
      {rewardModalOpen && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
          onClick={() => setRewardModalOpen(false)}
        >
          <div
            className="paper-card w-full max-w-sm space-y-3 p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="font-serif text-base font-semibold text-ink">
              {editingRewardId ? "编辑奖励" : "上架新奖励"}
            </h3>
            <input
              value={rName}
              onChange={(e) => setRName(e.target.value)}
              placeholder="例如：看 1 集动画 / 5 话漫画"
              className="w-full rounded-lg border border-hairline bg-canvas/70 px-3 py-2 text-sm text-ink"
            />
            <div className="grid grid-cols-2 gap-2 text-xs">
              <label className="space-y-1 text-ink-muted">
                消耗金币
                <input
                  type="number"
                  min={0}
                  value={rCost}
                  onChange={(e) => setRCost(e.target.value)}
                  className="w-full rounded-lg border border-hairline bg-canvas/70 px-2.5 py-1.5 text-ink"
                />
              </label>
              <label className="space-y-1 text-ink-muted">
                限购策略
                <select
                  value={rLimitType}
                  onChange={(e) => setRLimitType(e.target.value as "unlimited" | "window")}
                  className="w-full rounded-lg border border-hairline bg-canvas/70 px-2 py-1.5 text-ink"
                >
                  <option value="unlimited">不限次</option>
                  <option value="window">周期限次</option>
                </select>
              </label>
            </div>
            {rLimitType === "window" && (
              <div className="grid grid-cols-2 gap-2 text-xs">
                <label className="space-y-1 text-ink-muted">
                  窗口天数
                  <input
                    type="number"
                    min={1}
                    value={rWindowDays}
                    onChange={(e) => setRWindowDays(e.target.value)}
                    className="w-full rounded-lg border border-hairline bg-canvas/70 px-2.5 py-1.5 text-ink"
                  />
                </label>
                <label className="space-y-1 text-ink-muted">
                  窗口内最多兑换
                  <input
                    type="number"
                    min={1}
                    value={rMaxRedeem}
                    onChange={(e) => setRMaxRedeem(e.target.value)}
                    className="w-full rounded-lg border border-hairline bg-canvas/70 px-2.5 py-1.5 text-ink"
                  />
                </label>
              </div>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRewardModalOpen(false)}
                className="rounded-lg border border-hairline px-3 py-1.5 text-xs text-ink-muted"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => void handleSaveReward()}
                className="rounded-lg bg-amberink px-4 py-1.5 text-xs font-medium text-white"
              >
                保存
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
