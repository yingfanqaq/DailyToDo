import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { BellOff, Plus, Trash2 } from "lucide-react";
import { dataClient } from "../../api/tauriTransport";
import { EmptyPaper, MarkdownView } from "../../components/PaperUI";
import { useAppStore } from "../../stores/useAppStore";
import type { ReviewItem, ReviewRating } from "../../types";
import { addDaysYmd } from "../../utils/format";

const RATINGS: Array<{ key: ReviewRating; label: string; hint: string; tone: string }> = [
  { key: "again", label: "忘了", hint: "明天再来", tone: "bg-dangerink-soft text-dangerink" },
  { key: "hard", label: "模糊", hint: "间隔稍微拉长", tone: "bg-amberink-soft text-amberink" },
  { key: "good", label: "记得", hint: "进入下一档间隔", tone: "bg-sage-soft text-sage" },
  { key: "easy", label: "秒答", hint: "直接跳一档", tone: "bg-lavender-soft text-lavender" }
];

const STAGE_NAMES = ["1 天", "3 天", "1 周", "2 周", "1 月", "2 月", "4 月"];

export function ReviewView() {
  const { reviewQueue, refreshReviews, refreshDay, todayDate, pushToast, ebbinghaus, setActiveTab } = useAppStore();
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    void refreshReviews();
  }, [refreshReviews]);

  const rate = async (item: ReviewItem, r: ReviewRating) => {
    try {
      const { timer, stopTimer } = useAppStore.getState();
      if (timer?.reviewItemId === item.id && !(await stopTimer(true))) return;
      const next = await dataClient.rateReview(item.id, r);
      await Promise.all([refreshReviews(), refreshDay()]);
      pushToast({ tone: "success", message: next.nextDueDate ? `下次 ${next.nextDueDate.slice(5)} 再见` : "这张卡已经掌握了 🎓" });
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    }
  };

  const mute = async (item: ReviewItem) => {
    await dataClient.setReviewStatus(item.id, "muted");
    await refreshReviews();
  };

  const add = async () => {
    if (!title.trim()) return;
    try {
      await dataClient.addReview(title.trim(), content.trim(), null, addDaysYmd(todayDate, 1));
      setTitle("");
      setContent("");
      setAdding(false);
      await refreshReviews();
      pushToast({ tone: "success", message: "新卡片明天开始出现" });
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    }
  };

  const due = reviewQueue?.due ?? [];
  const upcoming = reviewQueue?.upcoming ?? [];
  const minutes = due.reduce((s, i) => s + i.suggestedMinutes, 0);

  return (
    <div className="mx-auto max-w-3xl space-y-6 pb-16">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-serif text-2xl font-bold text-ink">复习</h1>
          <p className="text-sm text-ink-muted">
            完成的任务会变成复习卡，按 1 天、3 天、1 周、2 周……的间隔回来。{reviewQueue ? `现在一共 ${reviewQueue.totalActive} 张在轮转。` : ""}
          </p>
        </div>
        <button type="button" onClick={() => setAdding((v) => !v)} className="inline-flex items-center gap-1.5 rounded-full bg-sage px-3 py-1.5 text-xs font-semibold text-white">
          <Plus className="h-3.5 w-3.5" />
          手动加一张
        </button>
      </header>

      {adding && (
        <form
          className="paper-card space-y-2 p-4"
          onSubmit={(e) => {
            e.preventDefault();
            void add();
          }}
        >
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="要复习什么，比如：LC 322 零钱兑换的状态转移" className="w-full rounded-row border border-hairline bg-canvas px-3 py-2 text-sm focus:border-sage focus:outline-none" />
          <textarea value={content} onChange={(e) => setContent(e.target.value)} rows={3} placeholder="要点 / 答案（可选，复习时展开看）" className="w-full rounded-row border border-hairline bg-canvas px-3 py-2 text-sm focus:border-sage focus:outline-none" />
          <div className="flex justify-end">
            <button type="submit" className="rounded-full bg-sage px-4 py-1.5 text-xs font-semibold text-white">
              添加
            </button>
          </div>
        </form>
      )}

      <section>
        <div className="mb-2 flex items-baseline gap-2 px-1">
          <h2 className="font-serif text-lg font-bold text-lavender">今天到期</h2>
          <span className="text-xs text-ink-muted num">
            {due.length} 张，约 {minutes} 分钟
          </span>
        </div>
        {due.length === 0 ? (
          <EmptyPaper title="今天没有到期的卡片" subtitle="完成带「会进复习」标记的任务后，它们会自动出现在这里。" />
        ) : (
          <ul className="space-y-3">
            <AnimatePresence initial={false}>
              {due.map((item) => (
                <motion.li key={item.id} layout exit={{ opacity: 0, x: 40 }} className="paper-card p-4">
                  <ReviewCard item={item} onRate={(r) => void rate(item, r)} onMute={() => void mute(item)} today={todayDate} />
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
        )}
      </section>

      {upcoming.length > 0 && (
        <section>
          <h2 className="mb-2 px-1 font-serif text-lg font-bold text-ink">接下来 7 天</h2>
          <ul className="divide-y divide-hairline rounded-panel border border-hairline bg-surface">
            {upcoming.map((i) => (
              <li key={i.id} className="flex items-center gap-3 px-4 py-2 text-sm">
                <span className="w-14 shrink-0 font-round text-xs text-ink-muted num">{i.nextDueDate?.slice(5)}</span>
                <span className="min-w-0 flex-1 truncate text-ink">{i.title}</span>
                <span className="text-xs text-ink-muted">第 {i.stage + 1} 轮</span>
                <button type="button" aria-label="删除卡片" onClick={() => void dataClient.deleteReview(i.id).then(refreshReviews)} className="rounded-full p-1 text-ink-muted hover:text-dangerink">
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {ebbinghaus.length > 0 && (
        <p className="px-1 text-xs text-ink-muted">
          速记和日记的回顾还有 {ebbinghaus.length} 条，
          <button type="button" onClick={() => setActiveTab("notes")} className="text-sage hover:underline">
            去速记页看看
          </button>
        </p>
      )}
    </div>
  );
}

function ReviewCard({ item, onRate, onMute, today }: { item: ReviewItem; onRate: (r: ReviewRating) => void; onMute: () => void; today: string }) {
  const [open, setOpen] = useState(false);
  const overdue = item.nextDueDate && item.nextDueDate < today;
  return (
    <div>
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-[0.95rem] font-semibold text-ink">{item.title}</p>
          <div className="mt-1 flex flex-wrap gap-1.5 text-[11px]">
            <span className="rounded-full bg-lavender-soft px-2 py-px text-lavender">第 {item.stage + 1} 轮</span>
            <span className="rounded-full bg-subtle px-2 py-px text-ink-muted num">建议 {item.suggestedMinutes} 分钟</span>
            {overdue && <span className="rounded-full bg-dangerink-soft px-2 py-px text-dangerink">逾期了，优先</span>}
            {item.lapses > 0 && <span className="rounded-full bg-subtle px-2 py-px text-ink-muted">忘过 {item.lapses} 次</span>}
          </div>
          {item.hint && <p className="mt-2 text-sm text-ink">👉 {item.hint}</p>}
        </div>
        <button type="button" title="不再提醒这张" onClick={onMute} className="rounded-full p-1.5 text-ink-muted hover:bg-subtle">
          <BellOff className="h-4 w-4" />
        </button>
      </div>
      {item.contentMd && (
        <div className="mt-2">
          <button type="button" onClick={() => setOpen((v) => !v)} className="text-xs text-sage hover:underline">
            {open ? "收起要点" : "先回忆，再展开要点"}
          </button>
          {open && <MarkdownView content={item.contentMd} className="mt-1 rounded-row bg-subtle/60 px-3 py-2 text-sm" />}
        </div>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        {RATINGS.map((r) => (
          <button key={r.key} type="button" onClick={() => onRate(r.key)} className={`rounded-full px-3.5 py-1.5 text-xs font-semibold ${r.tone}`} title={r.hint}>
            {r.label}
          </button>
        ))}
        <span className="ml-auto self-center text-[11px] text-ink-muted">记得的话下一档：{STAGE_NAMES[Math.min(item.stage + 1, STAGE_NAMES.length - 1)]}</span>
      </div>
    </div>
  );
}
