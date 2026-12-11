import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { parseSmsMessages, type SmsMessage } from '../sms';

type SmsList = { kind: 'loading' } | { kind: 'ready'; messages: SmsMessage[] } | { kind: 'error'; error: unknown };

export function useSmsList(enabled: boolean) {
  const [result, setResult] = useState<SmsList>({ kind: 'loading' });
  const refresh = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let pending: AbortController | null = null;
    let retryOnVisible = true;

    const stop = () => {
      if (!pending) return;
      pending.abort();
      pending = null;
      retryOnVisible = true;
    };

    const read = () => {
      if (pending || document.visibilityState !== 'visible') return;
      const controller = new AbortController();
      pending = controller;
      retryOnVisible = false;
      setResult({ kind: 'loading' });
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]);
      void api.sms(signal).then((raw) => parseSmsMessages(raw, '')).then((messages) => {
        if (pending === controller) setResult({ kind: 'ready', messages });
      }).catch((error: unknown) => {
        if (pending !== controller) return;
        setResult({ kind: 'error', error });
      }).finally(() => {
        if (pending === controller) pending = null;
      });
    };

    const visibilityChanged = () => {
      if (document.visibilityState === 'hidden') stop();
      else if (retryOnVisible) read();
    };

    refresh.current = read;
    const initial = window.setTimeout(read, 0);
    document.addEventListener('visibilitychange', visibilityChanged);
    return () => {
      window.clearTimeout(initial);
      document.removeEventListener('visibilitychange', visibilityChanged);
      refresh.current = null;
      stop();
    };
  }, [enabled]);

  return { result, reload: () => refresh.current?.() };
}
