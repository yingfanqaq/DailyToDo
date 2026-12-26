import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { motion, MotionConfig } from "framer-motion";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { register, unregisterAll } from "@tauri-apps/plugin-global-shortcut";
import {
  BarChart3,
  Code2,
  Eye,
  EyeOff,
  Feather,
  Map,
  MessageCircleHeart,
  Moon,
  MoreHorizontal,
  PictureInPicture2,
  Repeat,
  Settings,
  Shirt,
  Sparkles,
  Sun,
  SunMedium,
  X
} from "lucide-react";
import {
  isRemoteHttpMode,
  isTauriRuntime,
  isWebServerMode,
  onAuthRequired,
  onSyncEvent,
  onTransportChange
} from "./api/httpTransport";
import { dataClient, onLocalChange } from "./api/tauriTransport";
import { AuthGate } from "./components/AuthGate";
import { CelebrationLayer } from "./components/Celebrations";
import { FocusTimerWidget } from "./components/FocusTimer";
import { LiveClock } from "./components/LiveClock";
import { Mascot } from "./components/Mascot";
import { LightboxModal, ToastStack } from "./components/PaperUI";
import { StickerBook } from "./components/StickerBook";
import { AgentView } from "./features/agent/AgentView";
import { focusAsk } from "./features/agent/AskBar";
import { CompanionDock } from "./features/agent/CompanionDock";
import { BlueprintView } from "./features/blueprint/BlueprintView";
import { HabitsMallView } from "./features/habits/HabitsMallView";
import { NotesReviewView } from "./features/notes/NotesReviewView";
import { OverlayCard } from "./features/overlay/OverlayCard";
import { QuickCaptureModal } from "./features/overlay/QuickCaptureModal";
import { onOpenTab, setPetOpen } from "./features/pet/petWindow";
import { ReviewView } from "./features/review/ReviewView";
import { SettingsView } from "./features/settings/SettingsView";
import { TodayView } from "./features/today/TodayView";
import { Wardrobe } from "./features/wardrobe/Wardrobe";
import { useDayRollover } from "./hooks/useDayRollover";
import { useMascotMood } from "./hooks/useMascotMood";
import { useAgentLive } from "./stores/useAgentLive";
import { useAppStore } from "./stores/useAppStore";
import type { TabKey } from "./types";
import { setSfxVolume } from "./utils/sfx";
import { formatCoins, isEditableTarget } from "./utils/format";
import { normalizeGlobalAccelerator, shortcutMatches } from "./utils/shortcuts";

const InsightsView = lazy(() => import("./features/insights/InsightsView").then((m) => ({ default: m.InsightsView })));

const NAV_ITEMS: Array<{ key: TabKey; label: string; icon: typeof SunMedium }> = [
  { key: "today", label: "今天", icon: SunMedium },
  { key: "agent", label: "对话", icon: MessageCircleHeart },
  { key: "blueprint", label: "蓝图", icon: Map },
  { key: "review", label: "复习", icon: Repeat },
  { key: "habits", label: "习惯与商城", icon: Sparkles },
  { key: "notes", label: "速记", icon: Feather },
  { key: "insights", label: "成就", icon: BarChart3 }
];

const MOBILE_PRIMARY_TABS: Array<{ key: TabKey; label: string; icon: typeof SunMedium }> = [
  { key: "today", label: "今天", icon: SunMedium },
  { key: "agent", label: "对话", icon: MessageCircleHeart },
  { key: "review", label: "复习", icon: Repeat },
  { key: "notes", label: "速记", icon: Feather }
];

const MOBILE_MORE_TABS: Array<{ key: TabKey; label: string; desc: string; icon: typeof SunMedium }> = [
  { key: "blueprint", label: "蓝图", desc: "周预算与常规课程表", icon: Map },
  { key: "habits", label: "习惯与商城", desc: "打卡领金币、兑换奖励", icon: Sparkles },
  { key: "insights", label: "成就", desc: "热力图、舒适区与复盘", icon: BarChart3 },
  { key: "settings", label: "设置", desc: "同步、AI 与外观排程", icon: Settings }
];

export default function App() {
  const {
    initialized,
    authLocked,
    activeTab,
    settings,
    overlay,
    shortcuts,
    coinBalance,
    todayDate,
    toasts,
    lightboxSrc,
    dayBundle,
    companion,
    reviewQueue,
    setActiveTab,
    setAuthLocked,
    setOverlay,
    setSettings,
    openQuickCapture,
    setStickerBookOpen,
    setWardrobeOpen,
    dismissToast,
    closeLightbox,
    bootstrap,
    syncFromServer,
    handleAgentEvent,
    handleSyncEvent,
    pushToast
  } = useAppStore();
  const mood = useMascotMood();
  const [mdToggleSignal, setMdToggleSignal] = useState(0);
  const [moreOpen, setMoreOpen] = useState(false);
  const [transportEpoch, setTransportEpoch] = useState(0);
  const [dockOpen, setDockOpen] = useState(false);
  const mainRef = useRef<HTMLElement>(null);
  const agentBusy = useAgentLive((s) => s.purpose !== null || s.background !== null);
  // Pages with their own ask bar don't need the floating companion.
  const docked = activeTab !== "today" && activeTab !== "agent";
  const bootStarted = useRef(false);
  const isTauri = isTauriRuntime();

  useEffect(() => {
    if (bootStarted.current) return;
    bootStarted.current = true;
    void bootstrap();
  }, [bootstrap]);

  useEffect(() => onTransportChange(() => setTransportEpoch((n) => n + 1)), []);

  useEffect(() => {
    return onAuthRequired(() => {
      if (isWebServerMode()) {
        setAuthLocked(true);
      }
    });
  }, [setAuthLocked]);

  // Agent progress and cross-device sync events stream in from the active backend.
  useEffect(() => {
    if (authLocked) return;
    let offAgent: (() => void) | undefined;
    let cancelled = false;
    // A function of its own per subscription, so a late unsubscribe can't remove a newer one.
    void dataClient.onAgentEvent((e) => handleAgentEvent(e)).then((fn) => {
      if (cancelled) fn();
      else offAgent = fn;
    });
    const offSync = isRemoteHttpMode() ? onSyncEvent(handleSyncEvent) : isTauri ? onLocalChange(handleSyncEvent) : undefined;
    return () => {
      cancelled = true;
      offAgent?.();
      offSync?.();
    };
  }, [handleAgentEvent, handleSyncEvent, transportEpoch, authLocked, isTauri]);

  // Refresh state when returning to foreground on iPhone PWA or Mac remote mode.
  useEffect(() => {
    if (!initialized || authLocked) return;
    const onVis = () => {
      if (document.visibilityState === "visible" && isRemoteHttpMode()) {
        void syncFromServer();
      }
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [initialized, authLocked, syncFromServer, transportEpoch]);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", settings.themeMode || "light");
    document.documentElement.style.setProperty("--font-scale", String(settings.fontScale || 1));
  }, [settings.themeMode, settings.fontScale]);

  // "安静模式" silences sounds as well as confetti.
  useEffect(() => {
    setSfxVolume(settings.surpriseLevel > 0 ? settings.soundVolume : 0);
  }, [settings.surpriseLevel, settings.soundVolume]);

  useDayRollover(() => {
    const state = useAppStore.getState();
    void state.refreshReviews();
    void state.refreshPortrait();
    void state.backgroundAi();
  });

  // The figures on the desktop come and go with the setting.
  const petOn = isTauri && settings.desktopPet !== "off";
  useEffect(() => {
    if (!isTauri || !initialized) return;
    void setPetOpen(petOn).catch((err) => pushToast({ tone: "error", message: `桌面小人没能出来：${err instanceof Error ? err.message : String(err)}` }));
  }, [isTauri, initialized, petOn, pushToast]);
  useEffect(() => (isTauri ? onOpenTab(setActiveTab) : undefined), [isTauri, setActiveTab]);

  useEffect(() => {
    if (!isTauri) return;
    const onUnload = () => {
      void dataClient.saveWindowMetrics().catch(() => undefined);
    };
    window.addEventListener("beforeunload", onUnload);
    return () => window.removeEventListener("beforeunload", onUnload);
  }, [isTauri]);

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
    mainRef.current?.scrollTo(0, 0);
    setDockOpen(false);
  }, [activeTab]);

  // "/" reaches the companion from any page.
  useEffect(() => {
    const onSlash = (event: KeyboardEvent) => {
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey || isEditableTarget(event.target)) return;
      event.preventDefault();
      if (docked) setDockOpen(true);
      focusAsk();
    };
    window.addEventListener("keydown", onSlash);
    return () => window.removeEventListener("keydown", onSlash);
  }, [docked]);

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

  const lastPetModeRef = useRef<"both" | "sheena" | "mimi">("both");
  if (settings.desktopPet !== "off") lastPetModeRef.current = settings.desktopPet;

  const handleTogglePet = async () => {
    const nextPet = settings.desktopPet === "off" ? lastPetModeRef.current : ("off" as const);
    const next = { ...settings, desktopPet: nextPet };
    setSettings(next);
    try {
      await dataClient.saveSettings(next);
      pushToast({ tone: "info", message: nextPet === "off" ? "已隐藏桌面宠物" : "桌面宠物已显示" });
    } catch (err) {
      if (useAppStore.getState().settings === next) setSettings(settings);
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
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

  if (authLocked) {
    return (
      <>
        <AuthGate
          mascotName={settings.mascotName}
          onUnlocked={async () => {
            setAuthLocked(false);
            await bootstrap();
          }}
        />
        <ToastStack toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  if (isTauri && overlay.enabled) {
    return (
      <MotionConfig reducedMotion="user">
        <OverlayCard />
        <FocusTimerWidget />
        <QuickCaptureModal />
        <CelebrationLayer />
        <ToastStack toasts={toasts} onDismiss={dismissToast} />
        <LightboxModal src={lightboxSrc} onClose={closeLightbox} />
      </MotionConfig>
    );
  }

  const badge = (key: TabKey): number | null => {
    if (key === "review") return reviewQueue?.due.length ?? (dayBundle?.tasks.filter((t) => t.tier === "review" && t.status === "pending").length || null);
    return null;
  };

  return (
    <MotionConfig reducedMotion="user">
    <div className="flex h-full flex-col bg-canvas text-ink md:flex-row">
      <aside className="hidden w-60 shrink-0 flex-col justify-between border-r border-hairline bg-surface/70 p-4 backdrop-blur md:flex">
        <div className="space-y-5">
          <button type="button" onClick={() => setActiveTab("agent")} className="flex w-full items-center gap-2 rounded-panel px-1 text-left" title={`跟${settings.mascotName}聊聊`}>
            <Mascot mood={mood} size={52} />
            <div>
              <p className="font-serif text-lg font-bold leading-tight text-ink">DailyTodo</p>
              <p className="text-xs text-ink-muted">跟{settings.mascotName}一起推进</p>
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

          <LiveClock timezone={settings.timezone} onClick={() => setActiveTab("settings")} />

          <nav className="space-y-1">
            {NAV_ITEMS.map(({ key, label, icon: Icon }) => {
              const active = activeTab === key;
              const n = badge(key);
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setActiveTab(key)}
                  className={`group relative flex w-full items-center gap-2.5 rounded-row px-3 py-2 text-sm transition-colors ${
                    active ? "font-semibold text-ink" : "text-ink-muted hover:bg-subtle hover:text-ink"
                  }`}
                >
                  {active && <motion.span layoutId="nav-active" className="absolute inset-0 rounded-row bg-sage-soft" transition={{ type: "spring", stiffness: 480, damping: 38 }} />}
                  <Icon className={`relative h-4 w-4 transition-transform duration-200 group-hover:scale-110 ${active ? "text-sage" : ""}`} />
                  <span className="relative flex-1 text-left">{label}</span>
                  {key === "agent" && agentBusy && <span className="relative h-2 w-2 animate-pulse rounded-full bg-sage" title={`${settings.mascotName}正在忙`} />}
                  {n ? <span className="relative rounded-full bg-lavender-soft px-1.5 font-round text-[11px] font-bold text-lavender num">{n}</span> : null}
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
            {isTauri && (
              <>
                <button
                  type="button"
                  onClick={() => void handleTogglePet()}
                  title={petOn ? "隐藏桌面宠物" : "显示桌面宠物"}
                  aria-label={petOn ? "隐藏桌面宠物" : "显示桌面宠物"}
                  className={`rounded-row p-2 transition ${
                    petOn ? "text-sage hover:bg-subtle" : "text-ink-muted hover:bg-subtle hover:text-ink"
                  }`}
                >
                  {petOn ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
                </button>
                <button type="button" onClick={() => void handleToggleOverlay()} title="切换桌角悬浮卡" className="rounded-row p-2 text-ink-muted hover:bg-subtle hover:text-ink">
                  <PictureInPicture2 className="h-4 w-4" />
                </button>
              </>
            )}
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

      <main
        ref={mainRef}
        className={
          activeTab === "agent"
            ? "pt-safe flex-1 overflow-hidden px-3 py-3 md:px-8 md:py-7"
            : "pt-safe flex-1 overflow-y-auto px-4 py-4 pb-20 md:px-8 md:py-7 md:pb-7"
        }
      >
        <motion.div
          key={activeTab}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2, ease: "easeOut" }}
          className={activeTab === "agent" ? "h-full" : ""}
        >
        {activeTab === "today" && <TodayView mdModeToggleSignal={mdToggleSignal} />}
        {activeTab === "agent" && <AgentView />}
        {activeTab === "blueprint" && <BlueprintView />}
        {activeTab === "review" && <ReviewView />}
        {activeTab === "habits" && <HabitsMallView />}
        {activeTab === "notes" && <NotesReviewView />}
        {activeTab === "insights" && <Suspense fallback={<div className="p-8 text-sm text-ink-muted">正在加载成就…</div>}><InsightsView /></Suspense>}
        {activeTab === "settings" && <SettingsView />}
        </motion.div>
      </main>

      <nav className="pb-safe flex items-center justify-around border-t border-hairline bg-surface/95 px-1 pt-1.5 backdrop-blur md:hidden">
        {MOBILE_PRIMARY_TABS.map(({ key, label, icon: Icon }) => {
          const n = badge(key);
          const active = activeTab === key && !moreOpen;
          return (
            <button
              key={key}
              type="button"
              onClick={() => {
                setMoreOpen(false);
                setActiveTab(key);
              }}
              className={`relative flex min-w-[56px] flex-col items-center gap-0.5 rounded-lg px-2 py-1 text-[10px] ${
                active ? "font-semibold text-sage" : "text-ink-muted"
              }`}
            >
              <Icon className="h-5 w-5" />
              <span>{label}</span>
              {n ? (
                <span className="absolute right-1.5 top-0.5 rounded-full bg-lavender px-1.5 font-round text-[9px] font-bold leading-tight text-white num">
                  {n}
                </span>
              ) : null}
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setMoreOpen((v) => !v)}
          className={`flex min-w-[56px] flex-col items-center gap-0.5 rounded-lg px-2 py-1 text-[10px] ${
            moreOpen || MOBILE_MORE_TABS.some((t) => t.key === activeTab) ? "font-semibold text-sage" : "text-ink-muted"
          }`}
        >
          <MoreHorizontal className="h-5 w-5" />
          <span>更多</span>
        </button>
      </nav>

      {moreOpen && (
        <div
          className="fixed inset-0 z-40 flex items-end bg-black/40 backdrop-blur-[1px] md:hidden"
          onClick={() => setMoreOpen(false)}
        >
          <div
            className="pb-safe w-full rounded-t-[24px] border-t border-hairline bg-surface p-4 shadow-float"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setMoreOpen(false);
                    setActiveTab("habits");
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full bg-amberink-soft px-3 py-1 text-xs font-bold text-amberink num"
                >
                  <span>🪙</span>
                  {formatCoins(coinBalance)}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMoreOpen(false);
                    setStickerBookOpen(true);
                  }}
                  className="inline-flex items-center gap-1 rounded-full bg-terracotta-soft px-3 py-1 text-xs font-bold text-terracotta num"
                >
                  <span>🍡</span>
                  {dayBundle?.stickerCount ?? 0}
                </button>
                {companion && settings.companionStyle !== "mochi" && (
                  <button
                    type="button"
                    onClick={() => {
                      setMoreOpen(false);
                      setWardrobeOpen(true);
                    }}
                    className="inline-flex items-center gap-1 rounded-full bg-lavender-soft px-3 py-1 text-xs font-bold text-lavender num"
                  >
                    <Shirt className="h-3.5 w-3.5" />
                    衣橱 ♥{companion.bondLevel}
                  </button>
                )}
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => void handleToggleTheme()}
                  className="rounded-full p-2 text-ink-muted hover:bg-subtle hover:text-ink"
                  aria-label={settings.themeMode === "dark" ? "切回白天" : "切到夜祭"}
                >
                  {settings.themeMode === "dark" ? <Sun className="h-4 w-4 text-amberink" /> : <Moon className="h-4 w-4" />}
                </button>
                <button
                  type="button"
                  onClick={() => setMoreOpen(false)}
                  className="rounded-full p-2 text-ink-muted hover:bg-subtle hover:text-ink"
                  aria-label="关闭菜单"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              {MOBILE_MORE_TABS.map(({ key, label, desc, icon: Icon }) => {
                const active = activeTab === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => {
                      setMoreOpen(false);
                      setActiveTab(key);
                    }}
                    className={`flex items-start gap-2.5 rounded-panel border p-3 text-left transition ${
                      active ? "border-sage bg-sage-soft/70" : "border-hairline bg-canvas/60"
                    }`}
                  >
                    <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${active ? "text-sage" : "text-ink-muted"}`} />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-ink">{label}</p>
                      <p className="text-[11px] text-ink-muted">{desc}</p>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="mt-3 grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  openQuickCapture("note");
                }}
                className="flex items-center justify-center gap-1.5 rounded-row border border-dashed border-hairline py-2.5 text-xs font-medium text-ink-muted hover:border-sage hover:text-ink"
              >
                <Feather className="h-3.5 w-3.5 text-sage" />
                随手速记
              </button>
              <button
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  openQuickCapture("code");
                }}
                className="flex items-center justify-center gap-1.5 rounded-row border border-dashed border-hairline py-2.5 text-xs font-medium text-ink-muted hover:border-lavender hover:text-ink"
              >
                <Code2 className="h-3.5 w-3.5 text-lavender" />
                记代码
              </button>
              <button
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  openQuickCapture("habit");
                }}
                className="flex items-center justify-center gap-1.5 rounded-row border border-dashed border-hairline py-2.5 text-xs font-medium text-ink-muted hover:border-terracotta hover:text-ink"
              >
                <Sparkles className="h-3.5 w-3.5 text-terracotta" />
                快录习惯
              </button>
            </div>
          </div>
        </div>
      )}

      {docked && <CompanionDock open={dockOpen} setOpen={setDockOpen} button={!petOn} />}
      <FocusTimerWidget beside={docked && !petOn ? "dock" : activeTab === "agent" ? "chat" : undefined} />
      <QuickCaptureModal />
      <StickerBook />
      <Wardrobe />
      <CelebrationLayer />
      <ToastStack toasts={toasts} onDismiss={dismissToast} raised={docked && !petOn} />
      <LightboxModal src={lightboxSrc} onClose={closeLightbox} />
    </div>
    </MotionConfig>
  );
}
