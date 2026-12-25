import { girlOf } from "./cast";
import { type Line, parseRuby } from "./lines";
import { songOf } from "./songs";
import { useCouple } from "./useOutfit";

/** A line of dialogue: Japanese with readings, the meaning underneath. `couple` says whose, if not of those who are there. */
export function SpokenLine({ line, couple }: { line: Line; couple?: string }) {
  const here = useCouple();
  const song = songOf(line.song);
  return (
    <div aria-live="polite">
      <p className={`font-round text-xs font-bold ${line.who === "mimi" ? "text-terracotta" : "text-sage"}`}>{girlOf(couple ?? here, line.who).name}</p>
      <p lang="ja" className="duo-line text-base text-ink">
        {parseRuby(line.ja).map((part, i) =>
          part.reading ? (
            <ruby key={i}>
              {part.text}
              <rt>{part.reading}</rt>
            </ruby>
          ) : (
            <span key={i}>{part.text}</span>
          )
        )}
      </p>
      <p className="text-xs text-ink-muted">{line.zh}</p>
      {song && (
        <p className="mt-1 truncate text-[10px] text-lavender" title={`${song.from}｜${song.about}`}>
          ♪ 想到了《<span lang="ja">{song.title}</span>》
        </p>
      )}
    </div>
  );
}
