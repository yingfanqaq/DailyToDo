import { useCallback, useRef } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Mascot } from "../../components/Mascot";
import { useDismiss } from "../../hooks/useDismiss";
import { useMascotMood } from "../../hooks/useMascotMood";
import { useAppStore } from "../../stores/useAppStore";
import { AskBar, focusAsk } from "./AskBar";
import { ConfirmationCards } from "./ConfirmationCards";

/** The companion on every page that has no ask bar of its own; "/" opens it even without the button. */
export function CompanionDock({ open, setOpen, button }: { open: boolean; setOpen: (open: boolean) => void; button: boolean }) {
  const mood = useMascotMood();
  const mascotName = useAppStore((s) => s.settings.mascotName);
  const todayDate = useAppStore((s) => s.todayDate);
  const waiting = useAppStore((s) => s.confirmations.some((c) => !c.stale));
  const ref = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), [setOpen]);
  useDismiss(ref, open, close);

  return (
    <div ref={ref} className="fixed bottom-5 right-6 z-40 hidden flex-col items-end gap-3 md:flex">
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: 16, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.96 }}
            transition={{ type: "spring", stiffness: 420, damping: 32 }}
            style={{ transformOrigin: "bottom right" }}
            className="max-h-[70vh] w-[26rem] space-y-3 overflow-y-auto rounded-panel border border-hairline bg-surface p-4 shadow-float"
          >
            <AskBar date={todayDate} compact />
            <ConfirmationCards />
          </motion.div>
        )}
      </AnimatePresence>
      {button && (
        <motion.button
          type="button"
          whileHover={{ y: -3 }}
          whileTap={{ scale: 0.9 }}
          aria-expanded={open}
          aria-label={`叫${mascotName}`}
          title={`叫${mascotName}（/）`}
          onClick={() => {
            setOpen(!open);
            if (!open) focusAsk();
          }}
          className="relative flex h-16 w-16 items-center justify-center rounded-full border border-hairline bg-surface shadow-float"
        >
          <Mascot mood={mood} size={48} />
          {waiting && !open && <span className="absolute right-1 top-1 h-3 w-3 rounded-full border-2 border-surface bg-terracotta" title="有一条等你确认" />}
        </motion.button>
      )}
    </div>
  );
}
