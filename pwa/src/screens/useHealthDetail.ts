import { LocalizedError } from '../locale';
import { useEffect, useState } from 'react';

interface DetailReading<T> {
  data: T;
  dashboardAt: number;
  receivedAt: number;
}

export function useHealthDetail<T>(load: (signal: AbortSignal) => Promise<T>, dashboardAt: number | null) {
  const [latest, setLatest] = useState<{ reading?: DetailReading<T>; error?: Error; interrupted?: boolean }>({});

  useEffect(() => {
    if (dashboardAt == null || document.visibilityState !== 'visible') return;
    const controller = new AbortController();
    const timeoutError = new LocalizedError('读取超时', 'Read timed out');
    const timeout = window.setTimeout(() => controller.abort(timeoutError), 10_000);
    let current = true;
    const cancel = () => {
      current = false;
      window.clearTimeout(timeout);
      controller.abort();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') return;
      cancel();
      setLatest((prior) => prior.reading ? { ...prior, interrupted: true } : prior);
    };
    document.addEventListener('visibilitychange', onVisibility);
    // Defer the request until React's development effect rehearsal has finished.
    const start = window.setTimeout(() => {
      if (!current) return;
      void load(controller.signal)
        .then((data) => {
          if (!current) return;
          controller.signal.throwIfAborted();
          setLatest({ reading: { data, dashboardAt, receivedAt: Date.now() } });
        })
        .catch((error: unknown) => {
          if (!current) return;
          const reason = controller.signal.reason;
          if (controller.signal.aborted && reason !== timeoutError) return;
          const failure = reason === timeoutError ? timeoutError
            : error instanceof Error ? error : new LocalizedError('读取失败', 'Read failed');
          setLatest((prior) => ({ ...prior, error: failure }));
        })
        .finally(() => window.clearTimeout(timeout));
    }, 0);
    return () => {
      window.clearTimeout(start);
      window.clearTimeout(timeout);
      document.removeEventListener('visibilitychange', onVisibility);
      cancel();
    };
  }, [dashboardAt, load]);

  return {
    ...latest,
    stale: latest.reading != null && (latest.reading.dashboardAt !== dashboardAt || latest.error != null || latest.interrupted === true),
  };
}
