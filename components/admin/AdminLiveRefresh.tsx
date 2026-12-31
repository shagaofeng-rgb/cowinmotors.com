"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";

// Skip background work. On return, catch up once only if an update was due.
function pollWhileVisible(run: () => void, intervalMs: number) {
  let timer: number | undefined;
  let due = Date.now() + intervalMs;
  function syncVisibility() {
    if (timer !== undefined) window.clearTimeout(timer);
    timer = undefined;
    if (document.visibilityState !== "visible") return;
    const now = Date.now();
    if (now >= due) {
      due = now + intervalMs;
      run();
    }
    timer = window.setTimeout(syncVisibility, due - now);
  }

  document.addEventListener("visibilitychange", syncVisibility);
  syncVisibility();
  return () => {
    if (timer !== undefined) window.clearTimeout(timer);
    document.removeEventListener("visibilitychange", syncVisibility);
  };
}

export function AdminLiveRefresh({ intervalMs = 30_000 }: { intervalMs?: number }) {
  const router = useRouter();
  useEffect(() => pollWhileVisible(() => router.refresh(), intervalMs), [intervalMs, router]);

  return (
    <div className="admin-live-status" aria-live="polite">
      <small>每 {Math.round(intervalMs / 1000)} 秒更新</small>
      <button type="button" aria-label="刷新数据" title="刷新数据" onClick={() => router.refresh()}><RefreshCw size={17} aria-hidden="true" /></button>
    </div>
  );
}
