import { LocalizedError } from '../locale';
import { useEffect, useState } from 'react';

type ReadResult<T> =
  | { kind: 'loading' }
  | { kind: 'ready'; data: T }
  | { kind: 'error'; error: unknown };

export function usePageRead<T>(load: (signal: AbortSignal) => Promise<T>, enabled: boolean) {
  const [attempt, setAttempt] = useState(0);
  const [completed, setCompleted] = useState<{ attempt: number; result: ReadResult<T> }>();

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(new LocalizedError('读取超时，请重试', 'Reading timed out. Try again.')), 10_000);
    let current = true;
    void load(controller.signal)
      .then((data) => {
        if (current) setCompleted({ attempt, result: { kind: 'ready', data } });
      })
      .catch((cause: unknown) => {
        if (current) {
          const error = controller.signal.aborted ? controller.signal.reason : cause;
          setCompleted({ attempt, result: { kind: 'error', error } });
        }
      })
      .finally(() => clearTimeout(timeout));
    return () => {
      current = false;
      clearTimeout(timeout);
      controller.abort();
    };
  }, [attempt, enabled, load]);

  const result: ReadResult<T> = completed?.attempt === attempt ? completed.result : { kind: 'loading' };
  return { result, reload: () => setAttempt(attempt + 1) };
}
