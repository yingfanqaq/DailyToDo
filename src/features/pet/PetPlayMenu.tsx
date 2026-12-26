import { useEffect, useRef, useState } from "react";
import { ChevronLeft, X } from "lucide-react";
import type { MotionName } from "../../components/duo/rig/motions";
import { activities, hands, outcome, type Activity, type Hand, type PlayStyle } from "./petPlay";

interface Props {
  name: string;
  style: PlayStyle;
  onChoose: (move: Activity) => void;
  onReact: (move: MotionName) => void;
  onClose: () => void;
}

const signs = { 石头: "✊", 剪刀: "✌️", 布: "✋" };
const tile = "flex items-center justify-center gap-1.5 rounded-row bg-subtle py-2 text-xs font-semibold text-ink transition hover:bg-sage-soft active:scale-95 disabled:opacity-60";

export function PetPlayMenu({ name, style, onChoose, onReact, onClose }: Props) {
  const [playing, setPlaying] = useState(false);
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
        <button type="button" aria-label="关闭互动" className="rounded-full p-1 text-ink-muted hover:bg-subtle" onClick={onClose}><X className="h-4 w-4" /></button>
      </header>
      {playing ? <Janken style={style} name={name} onReact={onReact} /> : (
        <>
          <div className={`grid gap-1.5 ${style.menu.length === 3 ? "grid-cols-2" : "grid-cols-3"}`}>
            <button type="button" className={`${tile} bg-sage-soft`} onClick={() => setPlaying(true)}>
              <span aria-hidden className="text-base">✊</span>猜拳
            </button>
            {style.menu.map((move) => (
              <button key={move} type="button" className={tile} onClick={() => onChoose(move)}>
                <span aria-hidden className="text-base">{activities[move][0]}</span>{activities[move][1]}
              </button>
            ))}
          </div>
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
