import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

/**
 * Keeps a scroll area at its end while content grows, unless the user scrolled up to
 * read. `resetKey` (e.g. the open thread) jumps back to the end when it changes.
 */
export function useStickToBottom(resetKey: unknown) {
  const scroller = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const [atEnd, setAtEnd] = useState(true);

  const toEnd = useCallback((behavior: ScrollBehavior = "auto") => {
    stick.current = true;
    setAtEnd(true);
    const el = scroller.current;
    el?.scrollTo({ top: el.scrollHeight, behavior });
  }, []);

  useLayoutEffect(() => toEnd(), [resetKey, toEnd]);

  useEffect(() => {
    if (!content.current) return;
    const observer = new ResizeObserver(() => {
      const el = scroller.current;
      if (el && stick.current) el.scrollTop = el.scrollHeight;
    });
    observer.observe(content.current);
    return () => observer.disconnect();
  }, []);

  const onScroll = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 56;
    setAtEnd(stick.current);
  }, []);

  return { scroller, content, onScroll, atEnd, toEnd };
}
