import { useEffect, useState } from "react";
import {
  CheckCircle2,
  Cloud,
  Download,
  KeyRound,
  Keyboard,
  Moon,
  Save,
  Sun,
  Trash2,
  Upload,
  UserRound
} from "lucide-react";
import { dataClient } from "../../api/tauriTransport";
import { PaperCard, SectionDot, StampBadge } from "../../components/PaperUI";
import { useAppStore } from "../../stores/useAppStore";
import type { AiConfig, AppSettings, ShortcutBinding } from "../../types";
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
    setUserProfile,
    setOverlay,
    refreshSettingsAll,
    refreshGoalsAndSections,
    bootstrap,
    pushToast
  } = useAppStore();

  const [aiDraft, setAiDraft] = useState<AiConfig>(aiConfig);
  const [testingAi, setTestingAi] = useState(false);
  const [profileDraft, setProfileDraft] = useState(userProfile);
  const [settingsDraft, setSettingsDraft] = useState<AppSettings>(settings);
  const [shortcutDrafts, setShortcutDrafts] = useState<ShortcutBinding[]>(shortcuts);
  const [launchOnLogin, setLaunchOnLogin] = useState(false);

  useEffect(() => {
    setAiDraft(aiConfig);
  }, [aiConfig]);

  useEffect(() => {
    setProfileDraft(userProfile);
  }, [userProfile]);

  useEffect(() => {
    setSettingsDraft(settings);
  }, [settings]);

  useEffect(() => {
    setShortcutDrafts(shortcuts);
  }, [shortcuts]);

  useEffect(() => {
    void dataClient
      .getLaunchOnLogin()
      .then(setLaunchOnLogin)
      .catch(() => setLaunchOnLogin(false));
  }, []);

  const handleSaveAi = async () => {
    try {
      await dataClient.saveAiConfig(aiDraft);
      await refreshSettingsAll();
      pushToast({ tone: "success", message: "DeepSeek 配置已保存到本机（导出备份时会自动脱敏）" });
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleTestAi = async () => {
    setTestingAi(true);
    try {
      await dataClient.saveAiConfig(aiDraft);
      const msg = await dataClient.testAiConnection();
      pushToast({ tone: "success", message: msg });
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
      const saved = await dataClient.saveSettings(settingsDraft);
      setSettings(saved);
      pushToast({ tone: "success", message: "外观与激励参数已保存" });
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleSaveShortcuts = async () => {
    try {
      await dataClient.saveShortcuts(shortcutDrafts);
      await refreshSettingsAll();
      pushToast({ tone: "success", message: "快捷键配置已保存并立即生效" });
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    }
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
      a.download = `dailytodo-v2-backup-${todayYmd()}.json`;
      a.click();
      URL.revokeObjectURL(url);
      pushToast({ tone: "success", message: "已导出 v2 备份（API Key 已自动剔除）" });
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleImport = async (file: File | null) => {
    if (!file) return;
    try {
      const text = await file.text();
      await dataClient.importDataV2(text);
      await bootstrap();
      pushToast({ tone: "success", message: "备份已成功恢复" });
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-5 pb-12">
      <div>
        <p className="text-xs font-medium tracking-wide text-ink-muted uppercase">SETTINGS</p>
        <h2 className="mt-0.5 font-serif text-2xl font-bold text-ink">偏好设置 & AI 配置</h2>
      </div>

      {/* DeepSeek AI Config */}
      <PaperCard className="space-y-3 border-terracotta/30">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-terracotta" />
            <h3 className="font-serif text-base font-semibold text-ink">DeepSeek AI 配置</h3>
          </div>
          <StampBadge tone="muted">仅存本机 · 备份自动脱敏</StampBadge>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-xs text-ink-muted">
            API Base URL
            <input
              value={aiDraft.baseUrl}
              onChange={(e) => setAiDraft((p) => ({ ...p, baseUrl: e.target.value }))}
              placeholder="https://api.deepseek.com"
              className="w-full rounded-lg border border-hairline bg-canvas/70 px-3 py-2 text-xs text-ink font-mono"
            />
          </label>
          <label className="space-y-1 text-xs text-ink-muted">
            模型名称
            <select
              value={aiDraft.model}
              onChange={(e) => setAiDraft((p) => ({ ...p, model: e.target.value }))}
              className="w-full rounded-lg border border-hairline bg-canvas/70 px-3 py-2 text-xs text-ink font-mono"
            >
              <option value="deepseek-chat">deepseek-chat（推荐，响应快）</option>
              <option value="deepseek-reasoner">deepseek-reasoner（深度推理）</option>
            </select>
          </label>
          <label className="space-y-1 text-xs text-ink-muted sm:col-span-2">
            API Key
            <input
              type="password"
              value={aiDraft.apiKey}
              onChange={(e) => setAiDraft((p) => ({ ...p, apiKey: e.target.value }))}
              placeholder="sk-..."
              className="w-full rounded-lg border border-hairline bg-canvas/70 px-3 py-2 text-xs text-ink font-mono"
            />
          </label>
        </div>

        <div className="flex flex-wrap justify-end gap-2">
          <button
            type="button"
            disabled={testingAi}
            onClick={() => void handleTestAi()}
            className="inline-flex items-center gap-1 rounded-xl border border-hairline bg-surface px-3.5 py-1.5 text-xs font-medium text-ink hover:bg-subtle disabled:opacity-50"
          >
            <CheckCircle2 className="h-3.5 w-3.5 text-sage" />
            {testingAi ? "测试中..." : "测试连接"}
          </button>
          <button
            type="button"
            onClick={() => void handleSaveAi()}
            className="inline-flex items-center gap-1 rounded-xl bg-terracotta px-4 py-1.5 text-xs font-medium text-white hover:opacity-90"
          >
            <Save className="h-3.5 w-3.5" />
            保存 AI 配置
          </button>
        </div>
      </PaperCard>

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

          <div className="flex justify-end pt-1">
            <button
              type="button"
              onClick={() => void handleSaveSettings()}
              className="rounded-xl bg-sage px-4 py-1.5 text-xs font-medium text-white"
            >
              保存设置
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
                底层已采用 UUID + updated_at + 软删除结构，待接入 VPS + Tailscale + iPhone PWA 同步。
              </span>
            </div>
          </div>
        </PaperCard>
      </div>

      {/* Shortcuts */}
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
    </div>
  );
}
