import { useEffect, useRef, useState } from "react";
import { ChevronLeft, X } from "lucide-react";
import type { MotionName } from "../../components/duo/rig/motions";
import type { Expression } from "../../components/duo/Face";
import type { Who } from "../../components/duo/lines";
import { activities, hands, outcome, type Activity, type Hand, type PlayStyle } from "./petPlay";

interface Props {
  name: string;
  greeting?: string;
  style: PlayStyle;
  onChoose: (move: Activity) => void;
  onReact: (move: MotionName) => void;
  expressions?: { who: Who; name: string; face?: Expression }[];
  onExpression: (who: Who, face?: Expression) => void;
  onImprovise: () => void;
  generating: boolean;
  onClose: () => void;
}

const signs = { 石头: "✊", 剪刀: "✌️", 布: "✋" };
const tile = "flex items-center justify-center gap-1.5 rounded-row bg-subtle py-2 text-xs font-semibold text-ink transition hover:bg-sage-soft active:scale-95 disabled:opacity-60";

export function PetPlayMenu({ name, greeting, style, onChoose, onReact, onClose, onImprovise, expressions, onExpression, generating }: Props) {
  const [playing, setPlaying] = useState(false);
  const [tab, setTab] = useState(0);
  const groups = style.menuGroups?.length
    ? style.menuGroups
    : style.menu.length > 5
      ? Array.from({ length: Math.ceil(style.menu.length / 5) }, (_, i) => ({
          label: `${i + 1}/${Math.ceil(style.menu.length / 5)}`,
          items: style.menu.slice(i * 5, (i + 1) * 5)
        }))
      : null;
  const activeTab = groups ? Math.min(tab, groups.length - 1) : 0;
  const visibleMenu = groups ? groups[activeTab].items : style.menu;
  useEffect(() => {
    setTab(0);
  }, [style]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <section aria-label="陪我玩" className="space-y-2">
      <header className="flex items-center gap-1 font-round text-sm font-bold text-sage">
        {playing && <button type="button" aria-label="返回互动菜单" className="rounded-full p-1 hover:bg-subtle" onClick={() => setPlaying(false)}><ChevronLeft className="h-4 w-4" /></button>}
        <span className="min-w-0 flex-1 truncate">{name} · {playing ? "石头剪刀布" : "陪我玩"}</span>
        {!playing && greeting && !style.menu.includes("wave") && (
          <button type="button" className="rounded-full bg-sage-soft px-2 py-0.5 text-xs hover:brightness-95" onClick={() => onChoose("wave")}>{greeting}</button>
        )}
        <button type="button" aria-label="关闭互动" className="rounded-full p-1 text-ink-muted hover:bg-subtle" onClick={onClose}><X className="h-4 w-4" /></button>
      </header>
      {playing ? <Janken style={style} name={name} onReact={onReact} /> : (
        <>
          {groups && (
            <div role="tablist" aria-label="动作分类" className="flex items-center gap-1">
              {groups.map((group, index) => (
                <button
                  key={group.label}
                  type="button"
                  role="tab"
                  aria-selected={activeTab === index}
                  onClick={() => setTab(index)}
                  className={`flex-1 rounded-full py-1 text-[11px] font-semibold transition ${activeTab === index ? "bg-sage text-white" : "bg-subtle text-ink-muted hover:bg-sage-soft hover:text-ink"}`}
                >
                  {group.label}
                </button>
              ))}
            </div>
          )}
          <div className={`grid gap-1.5 ${visibleMenu.length === 3 ? "grid-cols-2" : "grid-cols-3"}`}>
            <button type="button" disabled={generating} className={`${tile} bg-sage-soft`} onClick={() => setPlaying(true)}>
              <span aria-hidden className="text-base">✊</span>猜拳
            </button>
            {visibleMenu.map((move) => (
              <button key={move} type="button" className={tile} onClick={() => onChoose(move)}>
                <span aria-hidden className="text-base">{activities[move][0]}</span>{move === "wave" && greeting ? greeting : activities[move][1]}
              </button>
            ))}
          </div>
          {expressions && <div className="space-y-1.5" role="group" aria-label="表情">
            {expressions.map(({ who, name, face }) => (
              <div key={who} role="group" aria-label={name + "的表情"} className="flex items-center gap-1">
                {expressions.length > 1 && <span className="w-10 truncate text-xs font-semibold text-sage">{name}</span>}
                {([["smile", "微笑"], ["shy", "害羞"], ["surprise", "惊呆"], ["cry", "哭哭"], ["joy", "高兴"]] as const).map(([value, label]) => (
                  <button type="button" key={value} aria-pressed={face === value}
                    className={`${tile} flex-1 aria-pressed:bg-sage aria-pressed:text-white`}
                    onClick={() => onExpression(who, face === value ? undefined : value)}>{label}</button>
                ))}
              </div>
            ))}
            {expressions.length > 1 && <div className="flex items-center justify-between text-xs text-ink-muted">
              <span>可分别选择，再点一次取消</span>
              <button type="button" className="rounded-full bg-sage-soft px-3 py-1 font-semibold text-sage" onClick={onClose}>完成</button>
            </div>}
          </div>}
          <button type="button" disabled={generating} onClick={onImprovise} className={`${tile} w-full bg-lavender-soft text-lavender`}>
            {generating ? "正在想台词…" : "AI 即兴聊聊"}
            {!generating && <span className="text-[10px] font-normal text-ink-muted">使用快速模型，可能计费</span>}
          </button>
          <p className="text-center text-[11px] text-ink-muted">{style.menu.includes("highfive") ? "举手时点我击掌，长按还有小动作" : "试试把鼠标停在我身上，或长按一下"}</p>
        </>
      )}
    </section>
  );
}

/** The result is picked before the reveal. Closing the game cancels the pending reaction. */
function Janken({ name, style, onReact }: Pick<Props, "name" | "style" | "onReact">) {
  const [tally, setTally] = useState({ you: 0, pet: 0 });
  const [round, setRound] = useState<{ you: Hand; pet: Hand; line: string } | null>(null);
  const [pending, setPending] = useState(false);
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const play = (you: Hand) => {
    if (pending) return;
    const pet = hands[Math.floor(Math.random() * hands.length)];
    setPending(true);
    onReact("think");
    timer.current = window.setTimeout(() => {
      const result = outcome(you, pet);
      const [move, line] = result === "draw" ? ["nod", "平手，再来！"] as const : style[result];
      setRound({ you, pet, line });
      setTally((s) => ({ you: s.you + Number(result === "lose"), pet: s.pet + Number(result === "win") }));
      setPending(false);
      onReact(move);
    }, 650);
  };
  return (
    <>
      <div className="rounded-row bg-sage-soft px-2 py-2 text-center" aria-live="polite">
        <div className="flex items-center justify-center gap-3 font-round text-sm font-bold text-ink">
          <span>你 {pending || !round ? "?" : signs[round.you]}</span>
          <span className="num rounded-full bg-surface px-3 py-0.5 text-sage">{tally.you} : {tally.pet}</span>
          <span>{pending || !round ? "?" : signs[round.pet]} {name}</span>
        </div>
        <p className="mt-1 text-xs text-ink">{pending ? "じゃん、けん…" : round?.line ?? "选一只手，一起出拳吧！"}</p>
      </div>
      <div className="grid grid-cols-3 gap-1.5">
        {hands.map((hand) => (
          <button key={hand} type="button" disabled={pending} className={tile} onClick={() => play(hand)}>
            <span aria-hidden className="text-base">{signs[hand]}</span>{hand}
          </button>
        ))}
      </div>
    </>
  );
}
