import { useEffect, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { register, unregisterAll } from "@tauri-apps/plugin-global-shortcut";
import {
  BarChart3,
  Feather,
  Map,
  MessageCircleHeart,
  Moon,
  PictureInPicture2,
  Repeat,
  Settings,
  Sparkles,
  Sun,
  SunMedium
} from "lucide-react";
import { dataClient } from "./api/tauriTransport";
import { CelebrationLayer } from "./components/Celebrations";
import { FocusTimerWidget } from "./components/FocusTimer";
import { Mascot } from "./components/Mascot";
import { LightboxModal, ToastStack } from "./components/PaperUI";
import { StickerBook } from "./components/StickerBook";
import { AgentView } from "./features/agent/AgentView";
import { BlueprintView } from "./features/blueprint/BlueprintView";
import { HabitsMallView } from "./features/habits/HabitsMallView";
import { InsightsView } from "./features/insights/InsightsView";
import { NotesReviewView } from "./features/notes/NotesReviewView";
import { OverlayCard } from "./features/overlay/OverlayCard";
import { QuickCaptureModal } from "./features/overlay/QuickCaptureModal";
import { ReviewView } from "./features/review/ReviewView";
import { SettingsView } from "./features/settings/SettingsView";
import { TodayView } from "./features/today/TodayView";
import { useMascotMood } from "./hooks/useMascotMood";
import { useAppStore } from "./stores/useAppStore";
import type { TabKey } from "./types";
import { formatCoins, isEditableTarget, todayYmd } from "./utils/format";
import { normalizeGlobalAccelerator, shortcutMatches } from "./utils/shortcuts";

const NAV_ITEMS: Array<{ key: TabKey; label: string; icon: typeof SunMedium }> = [
  { key: "today", label: "今天", icon: SunMedium },
  { key: "agent", label: "团子", icon: MessageCircleHeart },
  { key: "blueprint", label: "蓝图", icon: Map },
  { key: "review", label: "复习", icon: Repeat },
  { key: "habits", label: "习惯与商城", icon: Sparkles },
  { key: "notes", label: "速记", icon: Feather },
  { key: "insights", label: "成就", icon: BarChart3 }
];

export default function App() {
  const {
    initialized,
    activeTab,
    settings,
    overlay,
    shortcuts,
    coinBalance,
    todayDate,
    toasts,
    lightboxSrc,
    dayBundle,
    reviewQueue,
    setActiveTab,
    setOverlay,
    setSettings,
    openQuickCapture,
    setStickerBookOpen,
    dismissToast,
    closeLightbox,
    bootstrap,
    initDay,
    handleAgentEvent,
    pushToast
  } = useAppStore();
  const mood = useMascotMood();
  const [mdToggleSignal, setMdToggleSignal] = useState(0);
  const bootStarted = useRef(false);

  useEffect(() => {
    if (bootStarted.current) return;
    bootStarted.current = true;
    void bootstrap();
  }, [bootstrap]);

  // Agent progress streams in from the backend.
  useEffect(() => {
    let off: (() => void) | undefined;
    void dataClient.onAgentEvent(handleAgentEvent).then((fn) => {
      off = fn;
    });
    return () => off?.();
  }, [handleAgentEvent]);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", settings.themeMode || "light");
    document.documentElement.style.setProperty("--font-scale", String(settings.fontScale || 1));
  }, [settings.themeMode, settings.fontScale]);

  // Midnight rollover: open the new day (scheduler runs once, stale routine instances expire).
  useEffect(() => {
    if (!initialized) return;
    let pending = false;
    const checkDay = async () => {
      const nowDay = todayYmd(settings.timezone);
      if (pending || !todayDate || nowDay === todayDate) return;
      pending = true;
      try {
        await initDay(nowDay);
        const state = useAppStore.getState();
        if (state.todayDate === nowDay) {
          void state.refreshReviews();
          void state.backgroundAi();
        }
      } finally {
        pending = false;
      }
    };
    const timer = window.setInterval(checkDay, 60_000);
    window.addEventListener("focus", checkDay);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", checkDay);
    };
  }, [initialized, settings.timezone, todayDate, initDay]);

  useEffect(() => {
    const onUnload = () => {
      void dataClient.saveWindowMetrics().catch(() => undefined);
    };
    window.addEventListener("beforeunload", onUnload);
    return () => window.removeEventListener("beforeunload", onUnload);
  }, []);

  const actionHandlerRef = useRef<(actionId: string) => Promise<void>>(async () => {});
  actionHandlerRef.current = async (actionId: string) => {
    try {
      switch (actionId) {
        case "toggle_overlay": {
          const next = await dataClient.toggleOverlay(!useAppStore.getState().overlay.enabled);
          setOverlay(next);
          break;
        }
        case "quick_capture": {
          const win = getCurrentWindow();
          await win.show();
          await win.setFocus();
          openQuickCapture("note");
          break;
        }
        case "focus_app": {
          const win = getCurrentWindow();
          await win.unminimize();
          await win.show();
          await win.setFocus();
          break;
        }
        case "toggle_md_mode":
          setMdToggleSignal((n) => n + 1);
          break;
        case "open_today":
          setActiveTab("today");
          break;
        case "open_plan":
          setActiveTab("blueprint");
          break;
        case "open_agent":
          setActiveTab("agent");
          break;
        case "open_review":
          setActiveTab("review");
          break;
        case "open_habits":
          setActiveTab("habits");
          break;
        case "open_notes":
          setActiveTab("notes");
          break;
        case "open_insights":
          setActiveTab("insights");
          break;
      }
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    }
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const inApp = shortcuts.filter((s) => s.scope === "in_app" && s.enabled);
      const matched = inApp.find((s) => shortcutMatches(event, s.accelerator));
      if (!matched) return;
      if (matched.actionId !== "toggle_md_mode" && isEditableTarget(event.target)) return;
      event.preventDefault();
      void actionHandlerRef.current(matched.actionId);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [shortcuts]);

  useEffect(() => {
    if (!("__TAURI_INTERNALS__" in window)) return;
    let cancelled = false;
    const bindGlobals = async () => {
      try {
        await unregisterAll();
        if (cancelled) return;
        for (const item of shortcuts.filter((s) => s.scope === "global" && s.enabled)) {
          const acc = normalizeGlobalAccelerator(item.accelerator);
          if (!acc) continue;
          await register(acc, (event) => {
            if (event.state === "Pressed") void actionHandlerRef.current(item.actionId);
          });
        }
      } catch {
        // OS-level conflicts are ignored
      }
    };
    if (shortcuts.length > 0) void bindGlobals();
    return () => {
      cancelled = true;
      void unregisterAll().catch(() => undefined);
    };
  }, [shortcuts]);

  const handleToggleTheme = async () => {
    const next = { ...settings, themeMode: (settings.themeMode === "dark" ? "light" : "dark") as "light" | "dark" };
    setSettings(next);
    try {
      await dataClient.saveSettings(next);
    } catch {
      // transient
    }
  };

  const handleToggleOverlay = async () => {
    try {
      setOverlay(await dataClient.toggleOverlay(!overlay.enabled));
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    }
  };

  if (!initialized) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 bg-canvas text-ink">
        <Mascot mood="sleepy" size={88} />
        <p className="text-sm text-ink-muted">{settings.mascotName}正在醒过来…</p>
      </div>
    );
  }

  if (overlay.enabled) {
    return (
      <>
        <OverlayCard />
        <FocusTimerWidget />
        <QuickCaptureModal />
        <CelebrationLayer />
        <ToastStack toasts={toasts} onDismiss={dismissToast} />
        <LightboxModal src={lightboxSrc} onClose={closeLightbox} />
      </>
    );
  }

  const badge = (key: TabKey): number | null => {
    if (key === "review") return reviewQueue?.due.length ?? (dayBundle?.tasks.filter((t) => t.tier === "review" && t.status === "pending").length || null);
    return null;
  };

  return (
    <div className="flex h-full flex-col bg-canvas text-ink md:flex-row">
      <aside className="hidden w-60 shrink-0 flex-col justify-between border-r border-hairline bg-surface/70 p-4 backdrop-blur md:flex">
        <div className="space-y-5">
          <button type="button" onClick={() => setActiveTab("agent")} className="flex w-full items-center gap-2 rounded-panel px-1 text-left" title={`和${settings.mascotName}聊聊`}>
            <Mascot mood={mood} size={52} />
            <div>
              <p className="font-serif text-lg font-bold leading-tight text-ink">DailyTodo</p>
              <p className="text-xs text-ink-muted">和{settings.mascotName}一起推进</p>
            </div>
          </button>

          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setActiveTab("habits")}
              title="金币：去商城兑换奖励"
              className="flex flex-1 items-center justify-between rounded-row bg-amberink-soft px-3 py-2 text-left hover:brightness-[0.98]"
            >
              <span className="text-base">🪙</span>
              <strong className="font-round text-base font-bold text-amberink num">{formatCoins(coinBalance)}</strong>
            </button>
            <button
              type="button"
              onClick={() => setStickerBookOpen(true)}
              title="贴纸册"
              className="flex items-center gap-1 rounded-row bg-terracotta-soft px-3 py-2 hover:brightness-[0.98]"
            >
              <span className="text-base">🍡</span>
              <strong className="font-round text-sm font-bold text-terracotta num">{dayBundle?.stickerCount ?? 0}</strong>
            </button>
          </div>

          <nav className="space-y-1">
            {NAV_ITEMS.map(({ key, label, icon: Icon }) => {
              const active = activeTab === key;
              const n = badge(key);
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setActiveTab(key)}
                  className={`flex w-full items-center gap-2.5 rounded-row px-3 py-2 text-sm transition-colors ${
                    active ? "bg-sage-soft font-semibold text-ink" : "text-ink-muted hover:bg-subtle hover:text-ink"
                  }`}
                >
                  <Icon className={`h-4 w-4 ${active ? "text-sage" : ""}`} />
                  <span className="flex-1 text-left">{label}</span>
                  {n ? <span className="rounded-full bg-lavender-soft px-1.5 font-round text-[11px] font-bold text-lavender num">{n}</span> : null}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="space-y-1.5 border-t border-hairline pt-3">
          <button
            type="button"
            onClick={() => openQuickCapture("note")}
            className="flex w-full items-center gap-2 rounded-row border border-dashed border-hairline px-3 py-1.5 text-xs text-ink-muted hover:border-sage hover:text-ink"
          >
            <Feather className="h-3.5 w-3.5 text-sage" />
            随手记一笔
          </button>
          <div className="flex items-center justify-between gap-1 pt-1">
            <button
              type="button"
              onClick={() => setActiveTab("settings")}
              className={`flex flex-1 items-center gap-2 rounded-row px-2.5 py-1.5 text-xs ${
                activeTab === "settings" ? "bg-subtle font-semibold text-ink" : "text-ink-muted hover:bg-subtle hover:text-ink"
              }`}
            >
              <Settings className="h-3.5 w-3.5" />
              设置
            </button>
            <button type="button" onClick={() => void handleToggleOverlay()} title="切换桌角悬浮卡" className="rounded-row p-2 text-ink-muted hover:bg-subtle hover:text-ink">
              <PictureInPicture2 className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => void handleToggleTheme()}
              title={settings.themeMode === "dark" ? "切回白天" : "切到夜祭"}
              className="rounded-row p-2 text-ink-muted hover:bg-subtle hover:text-ink"
            >
              {settings.themeMode === "dark" ? <Sun className="h-4 w-4 text-amberink" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </aside>

      <main className="flex-1 overflow-y-auto px-4 py-5 md:px-8 md:py-7">
        {activeTab === "today" && <TodayView mdModeToggleSignal={mdToggleSignal} />}
        {activeTab === "agent" && <AgentView />}
        {activeTab === "blueprint" && <BlueprintView />}
        {activeTab === "review" && <ReviewView />}
        {activeTab === "habits" && <HabitsMallView />}
        {activeTab === "notes" && <NotesReviewView />}
        {activeTab === "insights" && <InsightsView />}
        {activeTab === "settings" && <SettingsView />}
      </main>

      <nav className="flex items-center justify-around border-t border-hairline bg-surface px-1 py-1.5 md:hidden">
        {[...NAV_ITEMS.slice(0, 4), { key: "settings" as TabKey, label: "设置", icon: Settings }].map(({ key, label, icon: Icon }) => (
          <button
            key={key}
            type="button"
            onClick={() => setActiveTab(key)}
            className={`flex flex-col items-center gap-0.5 rounded-lg px-2 py-1 text-[10px] ${activeTab === key ? "font-semibold text-sage" : "text-ink-muted"}`}
          >
            <Icon className="h-4 w-4" />
            {label.slice(0, 2)}
          </button>
        ))}
      </nav>

      <FocusTimerWidget />
      <QuickCaptureModal />
      <StickerBook />
      <CelebrationLayer />
      <ToastStack toasts={toasts} onDismiss={dismissToast} />
      <LightboxModal src={lightboxSrc} onClose={closeLightbox} />
    </div>
  );
}
