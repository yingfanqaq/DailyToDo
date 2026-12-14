import { useEffect, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { register, unregisterAll } from "@tauri-apps/plugin-global-shortcut";
import {
  BarChart3,
  BookOpen,
  CalendarRange,
  Coins,
  Compass,
  Feather,
  Moon,
  PictureInPicture2,
  Settings,
  Sparkles,
  Sun
} from "lucide-react";
import { dataClient } from "./api/tauriTransport";
import { LightboxModal, ToastStack } from "./components/PaperUI";
import { HabitsMallView } from "./features/habits/HabitsMallView";
import { InsightsView } from "./features/insights/InsightsView";
import { NotesReviewView } from "./features/notes/NotesReviewView";
import { OverlayCard } from "./features/overlay/OverlayCard";
import { QuickCaptureModal } from "./features/overlay/QuickCaptureModal";
import { PlanStudioView } from "./features/plan/PlanStudioView";
import { SettingsView } from "./features/settings/SettingsView";
import { TodayView } from "./features/today/TodayView";
import { useAppStore } from "./stores/useAppStore";
import type { TabKey } from "./types";
import { formatCoins, isEditableTarget, todayYmd } from "./utils/format";
import { normalizeGlobalAccelerator, shortcutMatches } from "./utils/shortcuts";

const NAV_ITEMS: Array<{ key: TabKey; label: string; icon: typeof BookOpen }> = [
  { key: "today", label: "今日手账", icon: BookOpen },
  { key: "plan", label: "规划工作台", icon: Compass },
  { key: "habits", label: "习惯与商城", icon: Sparkles },
  { key: "notes", label: "速记与回顾", icon: Feather },
  { key: "insights", label: "成就与节奏", icon: BarChart3 }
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
    setActiveTab,
    setOverlay,
    setSettings,
    openQuickCapture,
    dismissToast,
    closeLightbox,
    bootstrap,
    refreshDay,
    pushToast
  } = useAppStore();

  const [mdToggleSignal, setMdToggleSignal] = useState(0);

  // Bootstrap once on mount
  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  // Apply warm paper Light / Lamp Dark theme & font scale
  useEffect(() => {
    document.documentElement.setAttribute("data-theme", settings.themeMode || "light");
    document.documentElement.style.setProperty("--font-scale", String(settings.fontScale || 1));
  }, [settings.themeMode, settings.fontScale]);

  // Midnight rollover detector (fixes v1 stale-day bug!)
  useEffect(() => {
    const timer = window.setInterval(() => {
      const nowDay = todayYmd();
      if (todayDate && nowDay !== todayDate) {
        void refreshDay(nowDay);
      }
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [todayDate, refreshDay]);

  // Persist logical window metrics cleanly on close
  useEffect(() => {
    const onUnload = () => {
      void dataClient.saveWindowMetrics().catch(() => undefined);
    };
    window.addEventListener("beforeunload", onUnload);
    return () => window.removeEventListener("beforeunload", onUnload);
  }, []);

  // Stable action dispatcher via ref (eliminates v1 shortcut unregister/re-register race!)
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
          setActiveTab("plan");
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

  // In-app keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const inApp = shortcuts.filter((s) => s.scope === "in_app" && s.enabled);
      const matched = inApp.find((s) => shortcutMatches(event, s.accelerator));
      if (!matched) return;
      // Allow Cmd+E to toggle MD mode even from inside inputs, block others when editing text
      if (matched.actionId !== "toggle_md_mode" && isEditableTarget(event.target)) return;
      event.preventDefault();
      void actionHandlerRef.current(matched.actionId);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [shortcuts]);

  // Global OS shortcuts — ONLY re-registers when `shortcuts` config actually changes!
  useEffect(() => {
    let cancelled = false;
    const bindGlobals = async () => {
      try {
        await unregisterAll();
        if (cancelled) return;
        const globals = shortcuts.filter((s) => s.scope === "global" && s.enabled);
        for (const item of globals) {
          const acc = normalizeGlobalAccelerator(item.accelerator);
          if (!acc) continue;
          await register(acc, (event) => {
            if (event.state === "Pressed") {
              void actionHandlerRef.current(item.actionId);
            }
          });
        }
      } catch {
        // Ignore OS-level shortcut conflicts gracefully
      }
    };
    if (shortcuts.length > 0) {
      void bindGlobals();
    }
    return () => {
      cancelled = true;
      void unregisterAll().catch(() => undefined);
    };
  }, [shortcuts]);

  const handleToggleTheme = async () => {
    const nextMode: "light" | "dark" = settings.themeMode === "dark" ? "light" : "dark";
    const next = { ...settings, themeMode: nextMode };
    setSettings(next);
    try {
      await dataClient.saveSettings(next);
    } catch {
      // ignore transient save error
    }
  };

  const handleToggleOverlay = async () => {
    try {
      const next = await dataClient.toggleOverlay(!overlay.enabled);
      setOverlay(next);
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    }
  };

  if (!initialized) {
    return (
      <div className="flex h-full items-center justify-center bg-canvas text-ink">
        <div className="text-center space-y-1">
          <h1 className="font-serif text-2xl font-bold">DailyTodo</h1>
          <p className="text-xs text-ink-muted">正在翻开今日手账...</p>
        </div>
      </div>
    );
  }

  // Compact Warm Desk Overlay Mode
  if (overlay.enabled) {
    return (
      <>
        <OverlayCard />
        <QuickCaptureModal />
        <ToastStack toasts={toasts} onDismiss={dismissToast} />
        <LightboxModal src={lightboxSrc} onClose={closeLightbox} />
      </>
    );
  }

  return (
    <div className="flex h-full flex-col bg-canvas text-ink md:flex-row">
      {/* Desktop Warm Sidebar */}
      <aside className="hidden w-56 shrink-0 flex-col justify-between border-r border-hairline bg-surface/85 p-4 md:flex">
        <div className="space-y-6">
          <div className="px-2">
            <div className="flex items-center gap-2">
              <CalendarRange className="h-5 w-5 text-terracotta" />
              <h1 className="font-serif text-lg font-bold tracking-tight text-ink">DailyTodo</h1>
            </div>
            <p className="mt-0.5 text-[11px] text-ink-muted">个人成长手账 · v2</p>
          </div>

          {/* Bounded Coin Balance Pill */}
          <button
            type="button"
            onClick={() => setActiveTab("habits")}
            className="flex w-full items-center justify-between rounded-xl border border-amberink/30 bg-amberink-soft/65 px-3 py-2 text-left transition-colors hover:bg-amberink-soft"
          >
            <span className="flex items-center gap-1.5 text-xs font-medium text-amberink">
              <Coins className="h-4 w-4" />
              手账金币
            </span>
            <strong className="font-serif text-base font-bold text-amberink tabular-nums">
              {formatCoins(coinBalance)}
            </strong>
          </button>

          {/* Primary Navigation */}
          <nav className="space-y-1">
            {NAV_ITEMS.map(({ key, label, icon: Icon }) => {
              const active = activeTab === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setActiveTab(key)}
                  className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-sm transition-colors ${
                    active
                      ? "bg-subtle font-semibold text-ink shadow-sm"
                      : "text-ink-muted hover:bg-subtle/60 hover:text-ink"
                  }`}
                >
                  <Icon className={`h-4 w-4 ${active ? "text-terracotta" : ""}`} />
                  {label}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Bottom Utility Actions */}
        <div className="space-y-1.5 border-t border-hairline pt-3">
          <button
            type="button"
            onClick={() => openQuickCapture("note")}
            className="flex w-full items-center gap-2 rounded-xl border border-dashed border-hairline px-3 py-1.5 text-xs text-ink-muted hover:border-sage hover:text-ink"
          >
            <Feather className="h-3.5 w-3.5 text-sage" />
            随手速记 / 快录
          </button>

          <div className="flex items-center justify-between gap-1 pt-1">
            <button
              type="button"
              onClick={() => setActiveTab("settings")}
              className={`flex flex-1 items-center gap-2 rounded-xl px-2.5 py-1.5 text-xs ${
                activeTab === "settings"
                  ? "bg-subtle font-semibold text-ink"
                  : "text-ink-muted hover:bg-subtle/60 hover:text-ink"
              }`}
            >
              <Settings className="h-3.5 w-3.5" />
              设置
            </button>
            <button
              type="button"
              onClick={() => void handleToggleOverlay()}
              title="切换桌角悬浮手账卡"
              className="rounded-xl p-2 text-ink-muted hover:bg-subtle hover:text-ink"
            >
              <PictureInPicture2 className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => void handleToggleTheme()}
              title={settings.themeMode === "dark" ? "切回日光手账" : "切到台灯夜读"}
              className="rounded-xl p-2 text-ink-muted hover:bg-subtle hover:text-ink"
            >
              {settings.themeMode === "dark" ? (
                <Sun className="h-4 w-4 text-amberink" />
              ) : (
                <Moon className="h-4 w-4" />
              )}
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="flex-1 overflow-y-auto px-4 py-5 md:px-8 md:py-6">
        {activeTab === "today" && <TodayView mdModeToggleSignal={mdToggleSignal} />}
        {activeTab === "plan" && <PlanStudioView mdModeToggleSignal={mdToggleSignal} />}
        {activeTab === "habits" && <HabitsMallView />}
        {activeTab === "notes" && <NotesReviewView />}
        {activeTab === "insights" && <InsightsView />}
        {activeTab === "settings" && <SettingsView />}
      </main>

      {/* Mobile / Narrow-Screen Bottom Tab Bar (Phase 2 iPhone PWA Ready!) */}
      <nav className="flex items-center justify-around border-t border-hairline bg-surface px-1 py-1.5 md:hidden">
        {NAV_ITEMS.map(({ key, label, icon: Icon }) => {
          const active = activeTab === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => setActiveTab(key)}
              className={`flex flex-col items-center gap-0.5 rounded-lg px-2 py-1 text-[10px] ${
                active ? "font-semibold text-terracotta" : "text-ink-muted"
              }`}
            >
              <Icon className="h-4 w-4" />
              {label.slice(0, 2)}
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setActiveTab("settings")}
          className={`flex flex-col items-center gap-0.5 rounded-lg px-2 py-1 text-[10px] ${
            activeTab === "settings" ? "font-semibold text-terracotta" : "text-ink-muted"
          }`}
        >
          <Settings className="h-4 w-4" />
          设置
        </button>
      </nav>

      <QuickCaptureModal />
      <ToastStack toasts={toasts} onDismiss={dismissToast} />
      <LightboxModal src={lightboxSrc} onClose={closeLightbox} />
    </div>
  );
}
