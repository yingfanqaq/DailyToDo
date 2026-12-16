import { useState } from "react";
import { LockKeyhole } from "lucide-react";
import { loginToServer } from "../api/httpTransport";
import { Mascot } from "./Mascot";

export function AuthGate({
  mascotName,
  onUnlocked
}: {
  mascotName: string;
  onUnlocked: () => Promise<void> | void;
}) {
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = token.trim();
    if (!cleaned || busy) return;
    setBusy(true);
    setError(null);
    try {
      await loginToServer(cleaned);
      setToken("");
      await onUnlocked();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-full flex-col items-center justify-center bg-canvas px-6 py-10 text-ink">
      <form onSubmit={(e) => void handleSubmit(e)} className="paper-card w-full max-w-sm space-y-5 p-6 text-center">
        <div className="flex flex-col items-center gap-2">
          <Mascot mood={error ? "worried" : "happy"} size={88} />
          <h1 className="font-serif text-xl font-bold text-ink">DailyTodo · {mascotName}</h1>
          <p className="text-xs text-ink-muted">输入同步口令解锁你的计划本，登录状态将在本设备保持 90 天。</p>
        </div>

        <label className="block space-y-1.5 text-left">
          <span className="inline-flex items-center gap-1 text-xs font-medium text-ink-muted">
            <LockKeyhole className="h-3.5 w-3.5 text-sage" />
            访问口令
          </span>
          <input
            type="password"
            autoComplete="current-password"
            autoFocus
            value={token}
            onChange={(e) => setToken(e.target.value)}
            placeholder="输入服务器访问口令…"
            className="w-full rounded-row border border-hairline bg-canvas px-3.5 py-2.5 text-sm text-ink focus:border-sage focus:outline-none"
          />
        </label>

        {error && (
          <p className="rounded-row bg-dangerink-soft px-3 py-2 text-xs text-dangerink">{error}</p>
        )}

        <button
          type="submit"
          disabled={busy || !token.trim()}
          className="w-full rounded-full bg-sage py-2.5 text-sm font-semibold text-white transition hover:brightness-105 disabled:opacity-50"
        >
          {busy ? "验证中…" : "进入手账"}
        </button>
      </form>
    </div>
  );
}
