import { useRef } from "react";
import { dataClient } from "../../api/tauriTransport";
import { useAppStore } from "../../stores/useAppStore";

const ARMED_MS = 6000;

/**
 * Loads the built-in study plan. It writes over the routines it once created, so when some
 * are there the first click only warns and the second one, soon after, does it.
 * (The desktop webview has no `window.confirm`.)
 */
export function useImportPlan(): () => Promise<void> {
  const { goals, pushToast, refreshBlueprint, initDay, todayDate } = useAppStore();
  const armedUntil = useRef(0);

  return async () => {
    const replaces = goals.some((g) => g.spec?.tags?.some((t) => t.startsWith("preset:")));
    if (replaces && Date.now() > armedUntil.current) {
      armedUntil.current = Date.now() + ARMED_MS;
      pushToast({ tone: "info", message: "这会用内置的旧计划覆盖你现在的常规安排。确定的话，6 秒内再点一次。" });
      return;
    }
    armedUntil.current = 0;
    try {
      const r = await dataClient.importStudyPlan();
      await refreshBlueprint();
      await initDay(todayDate, true);
      pushToast({ tone: "success", message: `载入完成：新建 ${r.createdRoutines} 个、更新 ${r.updatedRoutines} 个常规计划，写入 ${r.memoriesAdded} 条记忆` });
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    }
  };
}
