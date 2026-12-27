import { useEffect, useState } from "react";
import {
  CheckCircle2,
  Cloud,
  Download,
  KeyRound,
  Keyboard,
  LogOut,
  Moon,
  Save,
  Server,
  Sun,
  Trash2,
  Upload,
  UserRound
} from "lucide-react";
import {
  checkServerAuth,
  cleanBaseUrl,
  getRemoteServerConfig,
  isRemoteHttpMode,
  isTauriRuntime,
  isWebServerMode,
  logoutAllDevices,
  logoutFromServer,
  MASKED_API_KEY,
  setRemoteServerConfig
} from "../../api/httpTransport";
import { dataClient } from "../../api/tauriTransport";
import { TIMEZONE_OPTIONS } from "../../components/LiveClock";
import { PaperCard, SectionDot } from "../../components/PaperUI";
import { coupleName, girlOf, hasTwin, matchingName, placesOf, themOf } from "../../components/duo/cast";
import { figureSetting, useCouple } from "../../components/duo/useOutfit";
import { useAppStore } from "../../stores/useAppStore";
import { useImportPlan } from "../blueprint/useImportPlan";
import { playSfx, setSfxVolume } from "../../utils/sfx";
import { type AiConfig, type AppSettings, type RemoteServerConfig, type ShortcutBinding } from "../../types";
import { SHORTCUT_LABELS } from "../../utils/shortcuts";
import { todayYmd } from "../../utils/format";

export function SettingsView() {
  const {
    settings,
    aiConfig,
    userProfile,
    shortcuts,
    overlay,
    sections,
    setSettings,
    setAiConfig,
    setUserProfile,
    setOverlay,
    refreshGoalsAndSections,
    bootstrap,
    pushToast
  } = useAppStore();

  const [aiDraft, setAiDraft] = useState<AiConfig>(aiConfig);
  const [testingAi, setTestingAi] = useState(false);
  const [profileDraft, setProfileDraft] = useState(userProfile);
  const [edits, setEdits] = useState<Partial<AppSettings>>({});
  const settingsDraft = { ...settings, ...edits };
  const [hours, setHours] = useState<string[] | null>(null);
  const shownHours = hours ?? WEEKDAY_NAMES.map((_, i) => String(Number(((settings.capacityMinutes[i] ?? 540) / 60).toFixed(2))));
  const setSettingsDraft = (edit: (prev: AppSettings) => AppSettings) => {
    setEdits((prev) => {
      const next = edit({ ...settings, ...prev });
      return Object.fromEntries(Object.entries(next).filter(([key, value]) => settings[key as keyof AppSettings] !== value));
    });
  };
  const [shortcutDrafts, setShortcutDrafts] = useState<ShortcutBinding[]>(shortcuts);
  const [launchOnLogin, setLaunchOnLogin] = useState(false);
  const isTauri = isTauriRuntime();
  const isWebServer = isWebServerMode();
  const isRemote = isRemoteHttpMode();
  const [remoteDraft, setRemoteDraft] = useState<RemoteServerConfig>(() => getRemoteServerConfig());
  const [testingRemote, setTestingRemote] = useState(false);
  const [savingRemote, setSavingRemote] = useState(false);
  const [remoteStatus, setRemoteStatus] = useState<string | null>(null);
  const apiKeyStoredOnServer = aiDraft.apiKey === MASKED_API_KEY;

  useEffect(() => {
    setAiDraft(aiConfig);
  }, [aiConfig]);

  useEffect(() => {
    setProfileDraft(userProfile);
  }, [userProfile]);

  useEffect(() => {
    setShortcutDrafts(shortcuts);
  }, [shortcuts]);

  useEffect(() => {
    if (!isTauri) return;
    void dataClient
      .getLaunchOnLogin()
      .then(setLaunchOnLogin)
      .catch(() => setLaunchOnLogin(false));
  }, [isTauri]);

  const handleTestRemote = async () => {
    const base = cleanBaseUrl(remoteDraft.baseUrl);
    if (!base) {
      setRemoteStatus("请先填写远端服务地址（例如 https://vps.xxx.ts.net）");
      return;
    }
    setTestingRemote(true);
    setRemoteStatus(null);
    try {
      const res = await checkServerAuth(base, remoteDraft.token);
      if (!res.reachable) {
        setRemoteStatus(`连接失败：${res.error || "请检查 Tailscale 是否已开启及地址是否正确"}`);
      } else if (!res.authenticated) {
        setRemoteStatus("服务器已连通，但访问口令不正确，请核对口令。");
      } else {
        setRemoteStatus(`连接成功 · dailytodo-server v${res.version ?? ""}（鉴权已通过）`);
      }
    } finally {
      setTestingRemote(false);
    }
  };

  const handleSaveRemote = async () => {
    const cleaned: RemoteServerConfig = {
      enabled: remoteDraft.enabled,
      baseUrl: cleanBaseUrl(remoteDraft.baseUrl),
      token: remoteDraft.token.trim()
    };
    setSavingRemote(true);
    setRemoteStatus(null);
    try {
      if (cleaned.enabled) {
        if (!cleaned.baseUrl) {
          pushToast({ tone: "error", message: "请填写远端服务地址" });
          return;
        }
        const res = await checkServerAuth(cleaned.baseUrl, cleaned.token);
        if (!res.reachable) {
          setRemoteStatus(`无法切换：${res.error || "服务器不可达"}`);
          pushToast({ tone: "error", message: "远端服务器不可达，未切换模式" });
          return;
        }
        if (!res.authenticated) {
          setRemoteStatus("无法切换：访问口令不正确");
          pushToast({ tone: "error", message: "访问口令不正确，未切换模式" });
          return;
        }
      }
      setRemoteServerConfig(cleaned);
      setRemoteDraft(cleaned);
      await bootstrap();
      pushToast({
        tone: "success",
        message: cleaned.enabled ? "已切换到 VPS 远端同步模式（与 iPhone 实时共用数据）" : "已切回本机 SQLite 数据库"
      });
    } finally {
      setSavingRemote(false);
    }
  };

  const handleWebLogout = async () => {
    await logoutFromServer();
    useAppStore.getState().setAuthLocked(true);
  };

  const handleLogoutEverywhere = async () => {
    if (!window.confirm("所有已登录的手机和浏览器都会退出，需要重新输入口令。继续吗？")) return;
    try {
      await logoutAllDevices();
      useAppStore.getState().setAuthLocked(true);
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleSaveAi = async () => {
    try {
      setAiConfig(await dataClient.saveAiConfig(aiDraft));
      pushToast({ tone: "success", message: isRemote ? "AI 配置已保存到同步服务器" : "AI 配置已保存到本机" });
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleTestAi = async () => {
    setTestingAi(true);
    try {
      const msg = await dataClient.testAiConnection(aiDraft);
      setAiConfig(await dataClient.saveAiConfig(aiDraft));
      pushToast({ tone: "success", message: `${msg} · 配置已保存` });
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    } finally {
      setTestingAi(false);
    }
  };

  const handleSaveProfile = async () => {
    try {
      const saved = await dataClient.saveUserProfile(profileDraft);
      setUserProfile(saved);
      pushToast({ tone: "success", message: "当前阶段画像已更新，下次规划自动生效" });
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleSaveSettings = async () => {
    try {
      if (shownHours.some((s) => !/^\d+(\.\d*)?$/.test(s) || Number(s) > 24)) {
        pushToast({ tone: "error", message: "每天专注时间请填写 0 到 24 小时，可输入小数" });
        return;
      }
      const prevTz = settings.timezone;
      const prevStart = settings.dayStartHour;
      const capacityMinutes = shownHours.map((s) => Math.round(Number(s) * 60));
      const saved = await dataClient.saveSettings({ ...settingsDraft, capacityMinutes });
      setSettings(saved);
      setEdits({});
      setHours(null);
      if (saved.timezone !== prevTz || saved.dayStartHour !== prevStart) {
        const nextToday = todayYmd(saved.timezone, new Date(), saved.dayStartHour ?? 4);
        await useAppStore.getState().initDay(nextToday);
      }
      pushToast({ tone: "success", message: "外观与排程设置已保存" });
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleSaveShortcuts = async () => {
    try {
      const shortcuts = await dataClient.saveShortcuts(shortcutDrafts);
      useAppStore.setState({ shortcuts });
      pushToast({ tone: "success", message: "快捷键配置已保存并立即生效" });
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    }
  };

  const savePetScale = () => {
    void dataClient.saveSettings(useAppStore.getState().settings).catch((err) => {
      pushToast({ tone: "error", message: `保存桌宠大小失败：${String(err)}` });
    });
  };

  const handleToggleLaunch = async (next: boolean) => {
    try {
      const enabled = await dataClient.setLaunchOnLogin(next);
      setLaunchOnLogin(enabled);
      pushToast({ tone: "info", message: enabled ? "已开启开机自启" : "已关闭开机自启" });
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleExport = async () => {
    try {
      const raw = await dataClient.exportDataV2();
      const blob = new Blob([raw], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `dailytodo-backup-${todayYmd(settings.timezone)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      pushToast({ tone: "success", message: "备份已导出（不含 API Key）" });
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleImport = async (file: File | null) => {
    if (!file) return;
    try {
      const text = await file.text();
      await dataClient.importDataV2(text);
      setEdits({});
      setHours(null);
      await bootstrap();
      pushToast({ tone: "success", message: "备份已成功恢复" });
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-5 pb-12">
      <div>
        <h1 className="font-serif text-2xl font-bold text-ink">设置</h1>
      </div>

      {/* Remote Sync Server (VPS / Tailscale) */}
      {(isTauri || isWebServer) && (
        <PaperCard className="space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Server className="h-4 w-4 text-sage" />
              <h3 className="font-serif text-base font-semibold text-ink">跨端同步（VPS）</h3>
            </div>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                isRemote ? "bg-sage-soft text-sage" : "bg-subtle text-ink-muted"
              }`}
            >
              {isWebServer ? "已连接远端服务" : isRemote ? "远端同步已开启" : "本机单机模式"}
            </span>
          </div>

          {isWebServer ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-row border border-hairline bg-canvas/60 px-3.5 py-2.5 text-xs">
              <div className="space-y-0.5">
                <p className="font-medium text-ink">当前服务：{window.location.origin}</p>
                <p className="text-ink-muted">所有改动实时写入 VPS 数据库，并与 Mac 桌面端同步。</p>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => void handleWebLogout()}
                  className="inline-flex items-center gap-1 rounded-full border border-hairline bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:bg-dangerink-soft hover:text-dangerink"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  退出登录
                </button>
                <button
                  type="button"
                  onClick={() => void handleLogoutEverywhere()}
                  className="rounded-full px-3 py-1.5 text-xs text-ink-muted hover:bg-dangerink-soft hover:text-dangerink"
                >
                  全部设备退出
                </button>
              </div>
            </div>
          ) : (
            <>
              <label className="flex items-center justify-between gap-3 rounded-row border border-hairline bg-canvas/60 px-3 py-2 text-xs text-ink">
                <div>
                  <p className="font-medium">启用远端 VPS 同步</p>
                  <p className="text-[11px] text-ink-muted">
                    开启后 Mac 与 iPhone 共用同一份 VPS 数据库，本机快捷键与桌角悬浮窗继续保留。
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={remoteDraft.enabled}
                  onChange={(e) => setRemoteDraft((p) => ({ ...p, enabled: e.target.checked }))}
                  className="h-4 w-4 shrink-0 accent-sage"
                />
              </label>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="space-y-1 text-xs text-ink-muted">
                  服务地址（Tailscale HTTPS）
                  <input
                    value={remoteDraft.baseUrl}
                    onChange={(e) => setRemoteDraft((p) => ({ ...p, baseUrl: e.target.value }))}
                    placeholder="https://your-vps.tailxxxx.ts.net"
                    className="w-full rounded-row border border-hairline bg-canvas px-3 py-2 font-mono text-xs text-ink"
                  />
                </label>
                <label className="space-y-1 text-xs text-ink-muted">
                  访问口令
                  <input
                    type="password"
                    value={remoteDraft.token}
                    onChange={(e) => setRemoteDraft((p) => ({ ...p, token: e.target.value }))}
                    placeholder="DAILYTODO_AUTH_TOKEN"
                    className="w-full rounded-row border border-hairline bg-canvas px-3 py-2 font-mono text-xs text-ink"
                  />
                </label>
              </div>

              {remoteStatus && (
                <p className="rounded-row bg-subtle/70 px-3 py-1.5 text-xs text-ink">{remoteStatus}</p>
              )}

              <div className="flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  disabled={testingRemote || savingRemote}
                  onClick={() => void handleTestRemote()}
                  className="inline-flex items-center gap-1 rounded-full border border-hairline bg-surface px-3.5 py-1.5 text-xs font-medium text-ink hover:bg-subtle disabled:opacity-50"
                >
                  <CheckCircle2 className="h-3.5 w-3.5 text-sage" />
                  {testingRemote ? "检测中…" : "测试连接"}
                </button>
                <button
                  type="button"
                  disabled={testingRemote || savingRemote}
                  onClick={() => void handleSaveRemote()}
                  className="inline-flex items-center gap-1 rounded-full bg-sage px-4 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
                >
                  <Save className="h-3.5 w-3.5" />
                  {savingRemote ? "切换中…" : "保存并生效"}
                </button>
              </div>
            </>
          )}
        </PaperCard>
      )}

      {/* AI models */}
      <PaperCard className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-sage" />
            <h3 className="font-serif text-base font-semibold text-ink">AI 模型</h3>
          </div>
          <span className="text-xs text-ink-muted">
            {isRemote ? "Key 只存在服务器数据库，不会传到浏览器，导出备份时自动去掉" : "Key 只存在本机，导出备份时会自动去掉"}
          </span>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-xs text-ink-muted">
            接口地址（OpenAI 兼容）
            <input
              value={aiDraft.baseUrl}
              onChange={(e) => setAiDraft((p) => ({ ...p, baseUrl: e.target.value }))}
              placeholder="https://api.deepseek.com"
              className="w-full rounded-row border border-hairline bg-canvas px-3 py-2 font-mono text-xs text-ink"
            />
          </label>
          <div className="space-y-1 text-xs text-ink-muted">
            <div className="flex items-center justify-between">
              <span>API Key</span>
              {apiKeyStoredOnServer && (
                <span className="inline-flex items-center gap-1.5 text-[11px] text-sage">
                  已保存在服务器
                  <button
                    type="button"
                    onClick={() => setAiDraft((p) => ({ ...p, apiKey: "" }))}
                    className="underline hover:text-dangerink"
                  >
                    清除
                  </button>
                </span>
              )}
            </div>
            <input
              type="password"
              value={apiKeyStoredOnServer ? "" : aiDraft.apiKey}
              onChange={(e) =>
                setAiDraft((p) => ({
                  ...p,
                  apiKey: e.target.value === "" && aiConfig.apiKey === MASKED_API_KEY ? MASKED_API_KEY : e.target.value
                }))
              }
              placeholder={apiKeyStoredOnServer ? "已安全保存在服务器（输入新 Key 可覆盖）" : "sk-..."}
              className="w-full rounded-row border border-hairline bg-canvas px-3 py-2 font-mono text-xs text-ink"
            />
          </div>
        </div>
        <div className="space-y-2">
          <p className="text-xs text-ink-muted">
            日常对话、打卡、晨间简报用快速模型；每周规划和周期复盘用深度模型（开思考模式）。模型名可以直接改，以后换别家的模型也只要改这里。
          </p>
          {(aiDraft.profiles ?? []).map((p, i) => (
            <div key={p.id} className="grid items-end gap-2 rounded-row border border-hairline p-3 sm:grid-cols-[1fr_1fr_auto_auto]">
              <label className="space-y-1 text-xs text-ink-muted">
                {p.id === "flash" ? "快速模型" : p.id === "pro" ? "深度模型" : p.label}
                <input
                  value={p.model}
                  onChange={(e) =>
                    setAiDraft((d) => ({ ...d, profiles: d.profiles.map((x, j) => (j === i ? { ...x, model: e.target.value } : x)) }))
                  }
                  className="w-full rounded-row border border-hairline bg-canvas px-3 py-1.5 font-mono text-xs text-ink"
                />
              </label>
              <label className="space-y-1 text-xs text-ink-muted">
                单独的接口地址（可空）
                <input
                  value={p.baseUrl}
                  placeholder="沿用上面的地址"
                  onChange={(e) =>
                    setAiDraft((d) => ({ ...d, profiles: d.profiles.map((x, j) => (j === i ? { ...x, baseUrl: e.target.value } : x)) }))
                  }
                  className="w-full rounded-row border border-hairline bg-canvas px-3 py-1.5 font-mono text-xs text-ink"
                />
              </label>
              <label className="flex items-center gap-1.5 pb-1.5 text-xs text-ink">
                <input
                  type="checkbox"
                  checked={p.thinking}
                  onChange={(e) =>
                    setAiDraft((d) => ({ ...d, profiles: d.profiles.map((x, j) => (j === i ? { ...x, thinking: e.target.checked } : x)) }))
                  }
                />
                思考模式
              </label>
              <select
                value={p.effort}
                disabled={!p.thinking}
                onChange={(e) =>
                  setAiDraft((d) => ({ ...d, profiles: d.profiles.map((x, j) => (j === i ? { ...x, effort: e.target.value } : x)) }))
                }
                className="rounded-row border border-hairline bg-canvas px-2 py-1.5 text-xs text-ink disabled:opacity-40"
                aria-label="思考强度"
              >
                <option value="low">low</option>
                <option value="high">high</option>
                <option value="max">max</option>
              </select>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          <button
            type="button"
            disabled={testingAi}
            onClick={() => void handleTestAi()}
            className="inline-flex items-center gap-1 rounded-full border border-hairline bg-surface px-3.5 py-1.5 text-xs font-medium text-ink hover:bg-subtle disabled:opacity-50"
          >
            <CheckCircle2 className="h-3.5 w-3.5 text-sage" />
            {testingAi ? "测试中…" : "测试连接并保存"}
          </button>
          <button
            type="button"
            disabled={testingAi}
            onClick={() => void handleSaveAi()}
            className="inline-flex items-center gap-1 rounded-full bg-sage px-4 py-1.5 text-xs font-semibold text-white"
          >
            <Save className="h-3.5 w-3.5" />
            保存
          </button>
        </div>
      </PaperCard>

      <PlannerSettingsCard draft={settingsDraft} setDraft={setSettingsDraft} hours={shownHours}
        setHours={setHours} save={handleSaveSettings} />

      {/* Current Stage Profile Card */}
      <PaperCard className="space-y-3">
        <div className="flex items-center gap-2">
          <UserRound className="h-4 w-4 text-sage" />
          <h3 className="font-serif text-base font-semibold text-ink">当前阶段画像卡（≤ 300 字）</h3>
        </div>
        <p className="text-xs text-ink-muted">
          把你近期的核心背景、截止日压力、精力规律或暂时想放缓的方向写在这里；每次找 AI 排计划或复盘都会自动带上，不用天天重复说明。
        </p>
        <textarea
          rows={4}
          value={profileDraft}
          onChange={(e) => setProfileDraft(e.target.value)}
          placeholder="例如：接下来两周核心是论文截稿；3 个月后有日语 N2 考试，最近有点不想学日语，只保持最低限度即可；平时晚上 11 点后效率偏低。"
          className="w-full rounded-xl border border-hairline bg-canvas/70 p-3 text-sm text-ink focus:border-sage focus:outline-none"
        />
        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => void handleSaveProfile()}
            className="rounded-xl bg-sage px-4 py-1.5 text-xs font-medium text-white hover:opacity-90"
          >
            保存阶段画像
          </button>
        </div>
      </PaperCard>

      {/* Appearance & Bounded Motivation Rules */}
      <div className="grid gap-5 md:grid-cols-2">
        <PaperCard className="space-y-3">
          <h3 className="font-serif text-base font-semibold text-ink">外观与激励规则</h3>
          <div className="flex items-center justify-between text-xs">
            <span className="text-ink-muted">手账主题</span>
            <div className="inline-flex rounded-lg border border-hairline bg-canvas p-0.5">
              <button
                type="button"
                onClick={() => setSettingsDraft((p) => ({ ...p, themeMode: "light" }))}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 ${
                  settingsDraft.themeMode === "light" ? "bg-surface text-ink shadow-sm" : "text-ink-muted"
                }`}
              >
                <Sun className="h-3.5 w-3.5 text-amberink" />
                日光手账
              </button>
              <button
                type="button"
                onClick={() => setSettingsDraft((p) => ({ ...p, themeMode: "dark" }))}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 ${
                  settingsDraft.themeMode === "dark" ? "bg-surface text-ink shadow-sm" : "text-ink-muted"
                }`}
              >
                <Moon className="h-3.5 w-3.5 text-amberink" />
                台灯夜读
              </button>
            </div>
          </div>

          <label className="flex items-center justify-between text-xs text-ink-muted">
            <span>主线全勤加成比例 ({Math.round(settingsDraft.mitBonusRate * 100)}%)</span>
            <input
              type="range"
              min={0}
              max={0.5}
              step={0.05}
              value={settingsDraft.mitBonusRate}
              onChange={(e) =>
                setSettingsDraft((p) => ({ ...p, mitBonusRate: Number(e.target.value) }))
              }
              className="w-32 accent-sage"
            />
          </label>

          <label className="flex items-center justify-between text-xs text-ink-muted">
            <span>每周生活意外豁免次数</span>
            <input
              type="number"
              min={0}
              max={7}
              value={settingsDraft.weeklyExcusedLimit}
              onChange={(e) =>
                setSettingsDraft((p) => ({ ...p, weeklyExcusedLimit: Number(e.target.value) }))
              }
              className="w-16 rounded-lg border border-hairline bg-canvas px-2 py-1 text-right text-ink"
            />
          </label>

          {isTauri && (
            <>
              <label className="flex items-center justify-between text-xs text-ink-muted">
                <span>显示桌面宠物</span>
                <input
                  type="checkbox"
                  checked={settings.desktopPet !== "off"}
                  onChange={(e) => {
                    const nextPet = e.target.checked ? ("both" as const) : ("off" as const);
                    const next = { ...settings, desktopPet: nextPet };
                    setSettings(next);
                    setEdits(({ desktopPet: _, ...rest }) => rest);
                    void dataClient
                      .saveSettings(next)
                      .then(() => pushToast({ tone: "info", message: nextPet === "off" ? "已隐藏桌面宠物" : "桌面宠物已显示" }))
                      .catch((err) => {
                        if (useAppStore.getState().settings === next) setSettings(settings);
                        pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
                      });
                  }}
                  className="h-4 w-4 accent-sage"
                />
              </label>

              <label className="flex items-center justify-between text-xs text-ink-muted">
                <span>桌面宠物大小 ({Math.round((settings.petScale ?? 1) * 100)}%)</span>
                <input
                  type="range"
                  min={0.55}
                  max={1.5}
                  step={0.05}
                  value={settings.petScale ?? 1}
                  onChange={(e) => {
                    const petScale = Number(e.target.value);
                    const next = { ...settings, petScale };
                    setSettings(next);
                  }}
                  onPointerUp={savePetScale}
                  onKeyUp={(e) => {
                    if (/^(Arrow|Home|End|Page)/.test(e.key)) savePetScale();
                  }}
                  className="w-32 accent-sage"
                />
              </label>

              <label className="flex items-center justify-between text-xs text-ink-muted">
                <span>悬浮窗透明度 ({Math.round(overlay.opacity * 100)}%)</span>
                <input
                  type="range"
                  min={0.6}
                  max={1}
                  step={0.02}
                  value={overlay.opacity}
                  onChange={(e) => {
                    const next = { ...overlay, opacity: Number(e.target.value) };
                    setOverlay(next);
                    void dataClient.updateOverlay(next);
                  }}
                  className="w-32 accent-terracotta"
                />
              </label>

              <label className="flex items-center justify-between text-xs text-ink-muted">
                <span>开机自动启动</span>
                <input
                  type="checkbox"
                  checked={launchOnLogin}
                  onChange={(e) => void handleToggleLaunch(e.target.checked)}
                  className="h-4 w-4 accent-sage"
                />
              </label>
            </>
          )}

          <div className="flex justify-end pt-1">
            <button
              type="button"
              onClick={() => void handleSaveSettings()}
              className="rounded-xl bg-sage px-4 py-1.5 text-xs font-medium text-white"
            >
              保存外观与排程
            </button>
          </div>
        </PaperCard>

        {/* Sections Management + Backup */}
        <PaperCard className="space-y-3">
          <h3 className="font-serif text-base font-semibold text-ink">板块管理 & 数据备份</h3>
          <div className="max-h-36 space-y-1.5 overflow-y-auto pr-1">
            {sections.map((s) => (
              <div
                key={s.id}
                className="flex items-center justify-between rounded-lg border border-hairline bg-canvas/60 px-2.5 py-1.5 text-xs"
              >
                <span className="flex items-center gap-2 text-ink">
                  <SectionDot color={s.color} size={8} />
                  {s.name}
                  <span className="text-[11px] text-ink-muted">（单位：{s.unit}）</span>
                </span>
                <button
                  type="button"
                  onClick={() =>
                    void dataClient
                      .deleteSection(s.id)
                      .then(refreshGoalsAndSections)
                      .then(() => pushToast({ tone: "info", message: `已归档板块「${s.name}」` }))
                  }
                  className="rounded p-1 text-ink-muted hover:text-dangerink"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>

          <div className="border-t border-hairline pt-3 space-y-2">
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void handleExport()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-hairline bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:bg-subtle"
              >
                <Download className="h-3.5 w-3.5 text-sage" />
                导出 JSON 备份
              </button>
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-hairline bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:bg-subtle">
                <Upload className="h-3.5 w-3.5 text-terracotta" />
                导入恢复备份
                <input
                  type="file"
                  accept="application/json"
                  className="hidden"
                  onChange={(e) => {
                    void handleImport(e.target.files?.[0] ?? null);
                    e.currentTarget.value = "";
                  }}
                />
              </label>
            </div>
            <div className="flex items-center gap-2 rounded-lg bg-subtle/60 px-3 py-2 text-[11px] text-ink-muted">
              <Cloud className="h-3.5 w-3.5 shrink-0 text-sage" />
              <span>
                {isRemote
                  ? "已连接 VPS 远端同步服务，Mac 与 iPhone 实时共用同一份 SQLite 数据库。"
                  : "当前使用本机数据库；可在上方「跨端同步（VPS）」开启同步，与 iPhone 共享数据。"}
              </span>
            </div>
          </div>
        </PaperCard>
      </div>

      {/* Shortcuts (Desktop only) */}
      {isTauri && (
        <PaperCard className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-2 font-serif text-base font-semibold text-ink">
              <Keyboard className="h-4 w-4 text-ink-muted" />
              快捷键配置
            </h3>
            <button
              type="button"
              onClick={() => void handleSaveShortcuts()}
              className="rounded-xl bg-sage px-3.5 py-1.5 text-xs font-medium text-white"
            >
              保存快捷键
            </button>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            {shortcutDrafts.map((b, idx) => (
              <div
                key={`${b.scope}:${b.actionId}`}
                className="flex items-center justify-between gap-2 rounded-xl border border-hairline bg-canvas/55 px-3 py-2 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-medium text-ink truncate">
                    {SHORTCUT_LABELS[b.actionId] ?? b.actionId}
                  </div>
                  <div className="text-[10px] text-ink-muted">
                    {b.scope === "global" ? "全局快捷键" : "应用内"}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <input
                    value={b.accelerator}
                    onChange={(e) =>
                      setShortcutDrafts((prev) =>
                        prev.map((x, i) => (i === idx ? { ...x, accelerator: e.target.value } : x))
                      )
                    }
                    className="w-28 rounded-md border border-hairline bg-surface px-2 py-1 text-center font-mono text-[11px] text-ink"
                  />
                  <input
                    type="checkbox"
                    checked={b.enabled}
                    onChange={(e) =>
                      setShortcutDrafts((prev) =>
                        prev.map((x, i) => (i === idx ? { ...x, enabled: e.target.checked } : x))
                      )
                    }
                    className="h-3.5 w-3.5 accent-sage"
                  />
                </div>
              </div>
            ))}
          </div>
        </PaperCard>
      )}
    </div>
  );
}


const WEEKDAY_NAMES = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];

function PlannerSettingsCard({ draft, setDraft, hours, setHours, save }: {
  draft: AppSettings;
  setDraft: (edit: (prev: AppSettings) => AppSettings) => void;
  hours: string[];
  setHours: (next: string[]) => void;
  save: () => Promise<void>;
}) {
  const { setWardrobeOpen } = useAppStore();
  const couple = useCouple();

  const importPlan = useImportPlan();

  return (
    <PaperCard className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-serif text-base font-semibold text-ink">排程与陪伴</h3>
          <p className="text-xs text-ink-muted">每天能用来专注的时间决定了排多少；碎片时间（通勤、手机）不占这个容量。</p>
        </div>
        <button
          type="button"
          onClick={() => void importPlan()}
          className="rounded-full bg-terracotta px-3.5 py-1.5 text-xs font-semibold text-white"
        >
          一键载入我的备考计划
        </button>
      </div>
      <div className="grid grid-cols-4 gap-2 sm:grid-cols-7">
        {WEEKDAY_NAMES.map((w, i) => (
          <label key={w} className="space-y-1 text-center text-xs text-ink-muted">
            {w}
            <input
              inputMode="decimal"
              value={hours[i]}
              onChange={(e) => {
                const next = [...hours];
                next[i] = e.target.value.replace(",", ".");
                setHours(next);
              }}
              className="w-full rounded-row border border-hairline bg-canvas px-2 py-1.5 text-center font-round text-sm text-ink num"
              aria-label={`${w}专注小时`}
            />
          </label>
        ))}
      </div>
      <p className="-mt-2 text-[11px] text-ink-muted">可填 7.5 小时，暂时减量请在「今天」里调整。</p>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <label className="space-y-1 text-xs text-ink-muted">
          <span className="flex items-center justify-between gap-2">
            <span>时区（多端共用）</span>
            <button
              type="button"
              onClick={() => {
                const localTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
                if (localTz) setDraft((d) => ({ ...d, timezone: localTz }));
              }}
              className="text-[11px] text-sage hover:underline"
            >
              使用本机时区
            </button>
          </span>
          <select
            value={draft.timezone}
            onChange={(e) => setDraft((d) => ({ ...d, timezone: e.target.value }))}
            className="w-full rounded-row border border-hairline bg-canvas px-3 py-1.5 text-sm text-ink"
          >
            {!TIMEZONE_OPTIONS.some((o) => o.value === draft.timezone) && draft.timezone && (
              <option value={draft.timezone}>{draft.timezone}</option>
            )}
            {TIMEZONE_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          <span className="block text-[11px]">电脑与手机统一按这里设定的时区切日与计时，不受设备系统时区差异影响。</span>
        </label>
        <label className="space-y-1 text-xs text-ink-muted">
          新的一天从几点开始
          <select
            value={draft.dayStartHour ?? 4}
            onChange={(e) => setDraft((d) => ({ ...d, dayStartHour: Number(e.target.value) }))}
            className="w-full rounded-row border border-hairline bg-canvas px-3 py-1.5 text-sm text-ink"
          >
            {[0, 1, 2, 3, 4, 5, 6].map((h) => (
              <option key={h} value={h}>
                {h === 0 ? "午夜 0 点" : `凌晨 ${h} 点`}
              </option>
            ))}
          </select>
          <span className="block text-[11px]">之前打卡、计时都算前一天，自动排程也等到这时才开始。</span>
        </label>
        <label className="space-y-1 text-xs text-ink-muted">
          每天复习预算（分钟）
          <input
            inputMode="numeric"
            value={draft.reviewBudgetMinutes}
            onChange={(e) => setDraft((d) => ({ ...d, reviewBudgetMinutes: Number(e.target.value.replace(/[^\d]/g, "")) || 0 }))}
            className="w-full rounded-row border border-hairline bg-canvas px-3 py-1.5 text-sm text-ink"
          />
        </label>
        <label className="space-y-1 text-xs text-ink-muted">
          怎么称呼助手
          <input
            value={draft.mascotName}
            onChange={(e) => setDraft((d) => ({ ...d, mascotName: e.target.value }))}
            className="w-full rounded-row border border-hairline bg-canvas px-3 py-1.5 text-sm text-ink"
          />
        </label>
        <label className="space-y-1 text-xs text-ink-muted">
          陪伴形象
          <select
            value={draft.companionStyle}
            onChange={(e) => {
              const companionStyle = e.target.value as AppSettings["companionStyle"];
              // The default name goes with whoever is on screen; a name of the user's own stays.
              setDraft((d) => ({
                ...d,
                companionStyle,
                mascotName: matchingName(d.mascotName, companionStyle, couple)
              }));
            }}
            className="w-full rounded-row border border-hairline bg-canvas px-3 py-1.5 text-sm text-ink"
          >
            <option value="roommates">{coupleName(couple)}（会说一点日语）</option>
            <option value="mochi">糯米团「团子」</option>
          </select>
          {draft.companionStyle !== "mochi" && (
            <button type="button" onClick={() => setWardrobeOpen(true)} className="block text-[11px] text-sage hover:underline">
              去衣橱换别的角色 →
            </button>
          )}
        </label>
        {draft.companionStyle !== "mochi" && hasTwin(couple) && (
          <label className="space-y-1 text-xs text-ink-muted">
            {coupleName(couple)}的样子
            <span className="flex gap-2">
              {(isTauriRuntime() ? (["home", "pet"] as const) : (["home"] as const))
                .map((place) => [figureSetting(couple, place), place === "home" ? "主窗口" : "桌面"] as const)
                .map(([key, name]) => (
                  <select
                    key={key}
                    aria-label={`${name}里的形象`}
                    value={draft[key] ?? "3d"}
                    onChange={(e) => setDraft((d) => ({ ...d, [key]: e.target.value as AppSettings["homeFigure"] }))}
                    className="w-full rounded-row border border-hairline bg-canvas px-3 py-1.5 text-sm text-ink"
                  >
                    <option value="2d">{isTauriRuntime() ? `${name}：动态 2D` : "动态 2D 形象"}</option>
                    <option value="3d">{isTauriRuntime() ? `${name}：3D` : "3D 立体模型"}</option>
                  </select>
                ))}
            </span>
            <span className="block text-[11px]">
              {isTauriRuntime() ? "主页小窗、衣橱和桌面气泡里也能随手切换。" : "主页小窗和衣橱里也能随手切换（手机省电可选 2D）。"}
            </span>
          </label>
        )}
        {isTauriRuntime() && (
          <>
            <label className="space-y-1 text-xs text-ink-muted">
              桌面宠物
              <select
                value={draft.desktopPet !== "off" && placesOf(couple).length === 1 ? "both" : draft.desktopPet}
                onChange={(e) => setDraft((d) => ({ ...d, desktopPet: e.target.value as AppSettings["desktopPet"] }))}
                className="w-full rounded-row border border-hairline bg-canvas px-3 py-1.5 text-sm text-ink"
              >
                {draft.companionStyle === "mochi" || placesOf(couple).length === 1 ? (
                  <option value="both">显示在桌面上</option>
                ) : (
                  <>
                    <option value="both">{coupleName(couple)}</option>
                    <option value="sheena">只有{girlOf(couple, "sheena").name}</option>
                    <option value="mimi">只有{girlOf(couple, "mimi").name}</option>
                  </>
                )}
                <option value="off">隐藏桌面宠物</option>
              </select>
              <span className="block text-[11px]">关掉主窗口后{themOf(couple)}还在，点一下就能问；也可在左下角快捷切换显示/隐藏。</span>
            </label>
            <label className="space-y-1 text-xs text-ink-muted">
              小人主动搭话
              <select
                value={draft.petChatter}
                onChange={(e) => setDraft((d) => ({ ...d, petChatter: e.target.value as AppSettings["petChatter"] }))}
                className="w-full rounded-row border border-hairline bg-canvas px-3 py-1.5 text-sm text-ink"
              >
                <option value="lively">多一点（约 25 分钟一次）</option>
                <option value="normal">适中（约 50 分钟一次）</option>
                <option value="quiet">不主动，只等我点</option>
              </select>
              <span className="block text-[11px]">计时的时候不会打扰，连续专注太久才会提醒。</span>
            </label>
            <label className="space-y-1 text-xs text-ink-muted">
              <span className="flex items-center gap-2 text-sm text-ink">
                <input type="checkbox" checked={draft.petAiLines ?? false}
                  onChange={(e) => setDraft((d) => ({ ...d, petAiLines: e.target.checked }))} />
                桌宠主动搭话时用 AI 生成台词
              </span>
              <span className="block text-[11px]">默认关闭。仅发送角色设定、时间和互动类型，使用快速模型，可能计费。每小时最多触发两次，安静模式下暂停。也可在「陪我玩」里手动生成。</span>
            </label>
          </>
        )}
        <label className="space-y-1 text-xs text-ink-muted">
          想听谁的歌（♪ 按钮，留空则不显示）
          <input
            value={draft.musicQuery ?? ""}
            onChange={(e) => setDraft((d) => ({ ...d, musicQuery: e.target.value }))}
            className="w-full rounded-row border border-hairline bg-canvas px-3 py-1.5 text-sm text-ink"
          />
        </label>
        <label className="space-y-1 text-xs text-ink-muted">
          音效音量{draft.soundVolume > 0 ? `（${draft.soundVolume}）` : "（关）"}
          <input
            type="range"
            min={0}
            max={100}
            step={5}
            value={draft.soundVolume}
            onChange={(e) => setDraft((d) => ({ ...d, soundVolume: Number(e.target.value) }))}
            onPointerUp={() => {
              setSfxVolume(draft.soundVolume);
              playSfx("done");
            }}
            className="w-full accent-sage"
          />
        </label>
        <label className="space-y-1 text-xs text-ink-muted">
          惊喜程度
          <select
            value={draft.surpriseLevel}
            onChange={(e) => setDraft((d) => ({ ...d, surpriseLevel: Number(e.target.value) }))}
            className="w-full rounded-row border border-hairline bg-canvas px-3 py-1.5 text-sm text-ink"
          >
            <option value={0}>关掉（安静模式）</option>
            <option value={1}>正常</option>
            <option value={2}>多一点彩纸和贴纸</option>
          </select>
        </label>
      </div>
      <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm text-ink">
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={draft.autoPlan} onChange={(e) => setDraft((d) => ({ ...d, autoPlan: e.target.checked }))} />
          每天自动按常规排好
        </label>
        <label className="flex items-center gap-2" title="最近几天完成量明显低于计划时，先按实际完成量 ×1.3 排，做得好会自动放宽">
          <input type="checkbox" checked={draft.adaptiveCapacity ?? true} onChange={(e) => setDraft((d) => ({ ...d, adaptiveCapacity: e.target.checked }))} />
          按最近完成量自动收紧容量
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={draft.autoBrief} onChange={(e) => setDraft((d) => ({ ...d, autoBrief: e.target.checked }))} />
          早上让 AI 写简报
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={draft.autoReflect} onChange={(e) => setDraft((d) => ({ ...d, autoReflect: e.target.checked }))} />
          盖体感印章后沉淀记忆
        </label>
      </div>
      <div className="flex justify-end">
        <button type="button" onClick={() => void save()} className="inline-flex items-center gap-1 rounded-full bg-sage px-4 py-1.5 text-xs font-semibold text-white">
          <Save className="h-3.5 w-3.5" />
          保存外观与排程
        </button>
      </div>
    </PaperCard>
  );
}
