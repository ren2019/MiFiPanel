import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { canControlCharge, confirmedBy, parseChargeControl, parseCharger, type ChargeUpdate } from './chargeControl';

async function readCharge(signal: AbortSignal) {
  const requestSignal = AbortSignal.any([signal, AbortSignal.timeout(10_000)]);
  const [control, charger] = await Promise.all([
    api.chargeControl(requestSignal).then(parseChargeControl),
    api.charger(requestSignal).then(parseCharger).catch(() => null),
  ]);
  requestSignal.throwIfAborted();
  return { control, charger, receivedAt: Date.now() };
}

type Reading = Awaited<ReturnType<typeof readCharge>>;
type ChargeSession = { signal: AbortSignal; reading: boolean; writing: boolean; revision: number };
type Mutation = { kind: 'saving' } | { kind: 'confirmed' }
  | { kind: 'error'; reason: 'interrupted' | 'unconfirmed' | 'no-readback' }
  | { kind: 'error'; reason: 'write-failed'; error: unknown; readback: boolean };

export function useChargeControl(enabled: boolean) {
  const session = useRef<ChargeSession | null>(null);
  const [snapshot, setSnapshot] = useState<{ reading?: Reading; stale?: boolean; error?: { cause: unknown } }>({});
  const [mutation, setMutation] = useState<Mutation | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let controller: AbortController | null = null;

    const poll = async () => {
      const current = session.current;
      if (!current || current.reading || current.writing) return;
      const revision = current.revision;
      current.reading = true;
      try {
        const reading = await readCharge(current.signal);
        if (!current.signal.aborted && revision === current.revision) setSnapshot({ reading });
      } catch (error) {
        if (!current.signal.aborted && revision === current.revision) setSnapshot((prior) => ({ ...prior, stale: true, error: { cause: error } }));
      } finally {
        current.reading = false;
      }
    };
    const stop = () => {
      controller?.abort();
      controller = null;
      session.current = null;
    };
    const updateVisibility = () => {
      stop();
      if (document.visibilityState !== 'visible') {
        setSnapshot((prior) => ({ ...prior, stale: true }));
        setMutation((prior) => prior?.kind === 'saving' ? { kind: 'error', reason: 'interrupted' } : prior);
        return;
      }
      controller = new AbortController();
      session.current = { signal: controller.signal, reading: false, writing: false, revision: 0 };
      void poll();
    };

    const start = window.setTimeout(updateVisibility, 0);
    const interval = window.setInterval(() => void poll(), 15_000);
    document.addEventListener('visibilitychange', updateVisibility);
    return () => {
      clearTimeout(start);
      clearInterval(interval);
      document.removeEventListener('visibilitychange', updateVisibility);
      stop();
    };
  }, [enabled]);

  async function apply(update: ChargeUpdate) {
    const current = session.current;
    if (!current || current.writing || document.visibilityState !== 'visible') return;
    current.writing = true;
    current.revision += 1;
    setMutation({ kind: 'saving' });
    let writeError: { cause: unknown } | undefined;
    try {
      await api.updateChargeControl(update, AbortSignal.any([current.signal, AbortSignal.timeout(10_000)]));
    } catch (error) {
      writeError = { cause: error };
    }
    if (current.signal.aborted) return;
    // A read started before the write cannot supersede the post-write sample.
    try {
      const reading = await readCharge(current.signal);
      if (current.signal.aborted) return;
      setSnapshot({ reading });
      if (writeError) setMutation({ kind: 'error', reason: 'write-failed', error: writeError.cause, readback: true });
      else if (reading.control.last_error || !canControlCharge(reading.control, reading.charger) || !confirmedBy(reading.control, update)) {
        setMutation({ kind: 'error', reason: 'unconfirmed' });
      } else setMutation({ kind: 'confirmed' });
    } catch (error) {
      if (current.signal.aborted) return;
      setSnapshot((prior) => ({ ...prior, stale: true, error: { cause: error } }));
      setMutation(writeError
        ? { kind: 'error', reason: 'write-failed', error: writeError.cause, readback: false }
        : { kind: 'error', reason: 'no-readback' });
    } finally {
      current.writing = false;
    }
  }

  return { ...snapshot, mutation, apply };
}
