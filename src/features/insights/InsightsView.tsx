import { useEffect, useState } from "react";
import { Award, Flame, Gift, Sparkles, TrendingUp } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from "recharts";
import { dataClient } from "../../api/tauriTransport";
import { EmptyPaper, MarkdownView, PaperCard, SectionDot, StampBadge } from "../../components/PaperUI";
import { useAppStore } from "../../stores/useAppStore";
import { FEELING_META, formatCoins, formatMinutes, todayYmd } from "../../utils/format";

export function InsightsView() {
  const { insights, refreshInsights, setCoinBalance, pushToast, settings } = useAppStore();
  const [generating, setGenerating] = useState<"week" | "month" | null>(null);
  const [editingTarget, setEditingTarget] = useState(false);
  const [targetVal, setTargetVal] = useState("12");

  useEffect(() => {
    void refreshInsights();
  }, []);

  if (!insights) {
    return <div className="p-8 text-sm text-ink-muted">正在汇总你的长期成长档案...</div>;
  }

  const season = insights.weeklySeason;
  const seasonPct = Math.min(
    100,
    Math.round((season.completedCoreTasks / Math.max(1, season.targetCoreTasks)) * 100)
  );
  const canClaimSeason = !season.claimedAt && season.completedCoreTasks >= season.targetCoreTasks;

  const handleClaimSeason = async () => {
    try {
      const [, newBal] = await dataClient.claimWeeklySeasonBonus();
      setCoinBalance(newBal);
      await refreshInsights();
      pushToast({ tone: "success", message: `🎉 领取本周赛季宝箱 +${formatCoins(season.bonusCoins)} 金币！` });
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleSaveTarget = async () => {
    try {
      await dataClient.updateWeeklySeason(Math.max(1, Number(targetVal) || 10), season.bonusCoins);
      setEditingTarget(false);
      await refreshInsights();
      pushToast({ tone: "info", message: "已更新本周弹性目标" });
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleGenerateReview = async (periodType: "week" | "month") => {
    setGenerating(periodType);
    try {
      await dataClient.aiGeneratePeriodReview(periodType);
      await refreshInsights();
      pushToast({
        tone: "success",
        message: periodType === "week" ? "本周 AI 节奏复盘已生成" : "本月 AI 节奏复盘已生成"
      });
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    } finally {
      setGenerating(null);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-5 pb-12">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-medium tracking-wide text-ink-muted uppercase">
            LIFETIME ACHIEVEMENTS & RHYTHM
          </p>
          <h2 className="mt-0.5 font-serif text-2xl font-bold text-ink">成就档案 & 可持续节奏</h2>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={generating !== null}
            onClick={() => void handleGenerateReview("week")}
            className="inline-flex items-center gap-1.5 rounded-xl bg-terracotta px-3.5 py-2 text-xs font-medium text-white hover:opacity-90 disabled:opacity-50"
          >
            <Sparkles className="h-3.5 w-3.5" />
            {generating === "week" ? "正在复盘本周..." : "生成本周 AI 复盘"}
          </button>
          <button
            type="button"
            disabled={generating !== null}
            onClick={() => void handleGenerateReview("month")}
            className="inline-flex items-center gap-1.5 rounded-xl border border-hairline bg-surface px-3.5 py-2 text-xs font-medium text-ink hover:bg-subtle disabled:opacity-50"
          >
            {generating === "month" ? "正在复盘本月..." : "生成月度复盘"}
          </button>
        </div>
      </div>

      {/* Top Lifetime Summary Cards (ONLY GO UP!) */}
      <div className="grid gap-3 sm:grid-cols-4">
        <PaperCard className="p-4">
          <div className="text-xs text-ink-muted">累计完成任务</div>
          <div className="mt-1 font-serif text-2xl font-bold text-ink tabular-nums">
            {insights.totalTasksCompleted} <span className="text-sm font-normal text-ink-muted">件</span>
          </div>
          <div className="mt-0.5 text-[11px] text-sage">永久留档，只增不减</div>
        </PaperCard>
        <PaperCard className="p-4">
          <div className="text-xs text-ink-muted">累计专注投入</div>
          <div className="mt-1 font-serif text-2xl font-bold text-ink tabular-nums">
            {formatMinutes(insights.totalMinutesInvested)}
          </div>
          <div className="mt-0.5 text-[11px] text-ink-muted">含计时、补记和未计时任务的估算</div>
        </PaperCard>
        <PaperCard className="p-4">
          <div className="flex items-center gap-1 text-xs text-ink-muted">
            <Flame className="h-3.5 w-3.5 text-terracotta" />
            当前活跃连胜
          </div>
          <div className="mt-1 font-serif text-2xl font-bold text-ink tabular-nums">
            {insights.currentStreakDays} <span className="text-sm font-normal text-ink-muted">天</span>
          </div>
          <div className="mt-0.5 text-[11px] text-ink-muted tabular-nums">
            历史最长 {insights.longestStreakDays} 天
          </div>
        </PaperCard>
        <PaperCard className="p-4">
          <div className="flex items-center justify-between text-xs text-ink-muted">
            <span>本周赛季 ({season.weekStart.slice(5)})</span>
            <button
              type="button"
              onClick={() => {
                setTargetVal(String(season.targetCoreTasks));
                setEditingTarget((v) => !v);
              }}
              className="text-terracotta hover:underline"
            >
              调目标
            </button>
          </div>
          {editingTarget ? (
            <div className="mt-2 flex items-center gap-1.5">
              <input
                type="number"
                min={1}
                value={targetVal}
                onChange={(e) => setTargetVal(e.target.value)}
                className="w-16 rounded border border-hairline bg-canvas px-2 py-1 text-xs text-ink"
              />
              <button
                type="button"
                onClick={() => void handleSaveTarget()}
                className="rounded bg-sage px-2 py-1 text-[11px] text-white"
              >
                定
              </button>
            </div>
          ) : (
            <>
              <div className="mt-1 font-serif text-xl font-bold text-ink tabular-nums">
                {season.completedCoreTasks} / {season.targetCoreTasks}
              </div>
              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-subtle">
                <div className="h-full rounded-full bg-sage transition-all" style={{ width: `${seasonPct}%` }} />
              </div>
              {canClaimSeason && (
                <button
                  type="button"
                  onClick={() => void handleClaimSeason()}
                  className="mt-2 inline-flex items-center gap-1 rounded-lg bg-amberink px-2.5 py-1 text-[11px] font-medium text-white"
                >
                  <Gift className="h-3 w-3" />
                  领宝箱 +{formatCoins(season.bonusCoins)}
                </button>
              )}
              {season.claimedAt && (
                <div className="mt-1 text-[11px] text-sage">✓ 本周宝箱已领</div>
              )}
            </>
          )}
        </PaperCard>
      </div>

      {/* Section Achievements Wall */}
      <PaperCard className="space-y-3">
        <div className="flex items-center gap-2">
          <Award className="h-4 w-4 text-amberink" />
          <h3 className="font-serif text-base font-semibold text-ink">各板块终身累计资产墙</h3>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {insights.sectionAchievements.map((sa) => (
            <div
              key={sa.sectionId}
              className="rounded-xl border border-hairline bg-canvas/60 p-3.5 space-y-1.5"
            >
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-2 text-sm font-semibold text-ink">
                  <SectionDot color={sa.color} size={10} />
                  {sa.sectionName}
                </span>
                <span className="text-xs text-ink-muted tabular-nums">
                  {formatMinutes(sa.totalMinutes)}
                </span>
              </div>
              <div className="flex items-baseline gap-3">
                <span className="font-serif text-2xl font-bold text-ink tabular-nums">
                  {sa.completedTasks}
                </span>
                <span className="text-xs text-ink-muted">
                  {sa.unit}任务完成{sa.habitCheckins > 0 ? ` · ${sa.habitCheckins} 次习惯` : ""}
                </span>
              </div>
            </div>
          ))}
        </div>
      </PaperCard>

      {/* Heatmap + Sustainable Comfort Zone */}
      <div className="grid gap-5 lg:grid-cols-12">
        <PaperCard className="space-y-3 lg:col-span-7">
          <div className="flex items-center justify-between">
            <h3 className="font-serif text-base font-semibold text-ink">近 20 周手账热力图</h3>
            <div className="flex items-center gap-1.5 text-[11px] text-ink-muted">
              <span>少</span>
              <span className="h-3 w-3 rounded-[3px] bg-subtle" />
              <span className="h-3 w-3 rounded-[3px] bg-sage/30" />
              <span className="h-3 w-3 rounded-[3px] bg-sage/60" />
              <span className="h-3 w-3 rounded-[3px] bg-sage" />
              <span>多</span>
            </div>
          </div>
          <div className="grid grid-flow-col grid-rows-7 gap-1 overflow-x-auto pb-1">
            {insights.heatmap.map((day) => {
              const intensity =
                day.completedCount === 0
                  ? day.excused
                    ? "bg-amberink-soft border border-amberink/40"
                    : "bg-subtle/80"
                  : day.completedCount <= 2
                    ? "bg-sage/35"
                    : day.completedCount <= 4
                      ? "bg-sage/65"
                      : "bg-sage";
              const feelingStr = day.feeling ? ` · ${FEELING_META[day.feeling].emoji}${FEELING_META[day.feeling].label}` : "";
              return (
                <div
                  key={day.date}
                  title={`${day.date}：完成 ${day.completedCount} 件${feelingStr}${day.excused ? " · 意外豁免" : ""}`}
                  className={`h-3.5 w-3.5 rounded-[3px] transition-transform hover:scale-125 ${intensity}`}
                />
              );
            })}
          </div>
        </PaperCard>

        <PaperCard className="space-y-3 lg:col-span-5">
          <div>
            <h3 className="flex items-center gap-1.5 font-serif text-base font-semibold text-ink">
              <TrendingUp className="h-4 w-4 text-terracotta" />
              你的可持续舒适区
            </h3>
            <p className="text-[11px] text-ink-muted">
              按当日排的件数对比完成率与「轻松/刚好」体感比例，帮你告别盲目贪多。
            </p>
          </div>
          <div className="h-48 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={insights.comfortZone} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border-hairline)" />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: "var(--ink-muted)" }} />
                <YAxis unit="%" domain={[0, 100]} tick={{ fontSize: 11, fill: "var(--ink-muted)" }} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "var(--bg-surface)",
                    borderColor: "var(--border-hairline)",
                    borderRadius: 10,
                    fontSize: 12
                  }}
                />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar dataKey="avgCompletionRate" name="平均完成率%" fill="#4E7A5B" radius={[4, 4, 0, 0]} />
                <Bar dataKey="comfortableRate" name="节奏舒适率%" fill="#C78A28" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </PaperCard>
      </div>

      {/* Archived DeepSeek Reviews */}
      <PaperCard className="space-y-3">
        <h3 className="font-serif text-base font-semibold text-ink">AI 节奏复盘归档</h3>
        {insights.aiReviews.length === 0 ? (
          <EmptyPaper
            title="还没有生成过 AI 复盘报告"
            subtitle="积累几天完成记录与体感印章后，点右上角「生成本周 AI 复盘」，让 DeepSeek 帮你客观复盘并微调下周节奏。"
          />
        ) : (
          <div className="space-y-3">
            {insights.aiReviews.map((rev) => (
              <div key={rev.id} className="rounded-xl border border-hairline bg-canvas/60 p-4 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <StampBadge tone={rev.periodType === "week" ? "sage" : "terracotta"}>
                    {rev.periodType === "week" ? "周度复盘" : "月度复盘"} · {rev.periodKey}
                  </StampBadge>
                  <span className="text-ink-muted tabular-nums">{todayYmd(settings.timezone, new Date(rev.createdAt))}</span>
                </div>
                <MarkdownView content={rev.contentMd} />
              </div>
            ))}
          </div>
        )}
      </PaperCard>
    </div>
  );
}
