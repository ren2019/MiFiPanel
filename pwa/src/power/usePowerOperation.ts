import { useEffect, useRef, useState } from 'react';
import { ApiError, api, getAddress, getToken, onSessionChange } from '../api';
import { isDemo } from '../demo';
import { normalizeDashboard } from '../normalize';

type PowerAction = Parameters<typeof api.power>[0];

type PowerStatus =
  | { kind: 'submitting' }
  | { kind: 'waiting-for-offline'; acknowledged: boolean }
  | { kind: 'waiting-for-recovery' }
  | { kind: 'recovered'; acknowledged: boolean; finishedAt: number }
  | { kind: 'unknown'; observedOffline: boolean; finishedAt: number }
  | { kind: 'rejected'; error: ApiError };

type PowerOperation = PowerStatus & { action: PowerAction; address: string; loginRequested: boolean };
const probeIntervalMs = 2_000;
const recoveryTimeoutMs = 180_000;

async function probeConnection(signal: AbortSignal) {
  try {
    const reading = await api.publicDashboard(AbortSignal.any([signal, AbortSignal.timeout(5_000)]));
    if (reading?.auth_mode !== 'zte' && reading?.auth_mode !== 'openui') return 'unknown';
    const { battery, wan_up } = normalizeDashboard(reading);
    return battery?.percent != null || wan_up != null ? 'online' : 'unknown';
  } catch (error) {
    const unreachable = error instanceof ApiError && (error.status === 0 || error.status >= 500);
    const timedOut = error instanceof DOMException && error.name === 'TimeoutError';
    return unreachable || timedOut ? 'offline' : 'unknown';
  }
}

export function usePowerOperation() {
  const [operation, setOperation] = useState<PowerOperation | null>(null);
  const active = useRef<{ address: string; controller: AbortController } | null>(null);
  const pending = operation?.kind === 'submitting' || operation?.kind === 'waiting-for-offline'
    || operation?.kind === 'waiting-for-recovery';

  useEffect(() => {
    const unsubscribe = onSessionChange(() => {
      const current = active.current;
      if (current && (current.address !== getAddress() || isDemo())) {
        current.controller.abort();
        active.current = null;
        setOperation((previous) => previous && {
          action: previous.action,
          address: previous.address,
          kind: 'unknown',
          loginRequested: false,
          observedOffline: previous.kind === 'waiting-for-recovery',
          finishedAt: Date.now(),
        });
      }
    });
    return () => {
      unsubscribe();
      active.current?.controller.abort();
    };
  }, []);

  async function start(action: PowerAction) {
    if (active.current || isDemo() || !getToken()) return;

    const address = getAddress();
    if (address === null) return;
    const controller = new AbortController();
    const { signal } = controller;
    active.current = { address, controller };
    const update = (status: PowerStatus) => {
      if (!signal.aborted) setOperation({ ...status, address, action, loginRequested: false });
    };

    update({ kind: 'submitting' });
    try {
      let acknowledged = false;
      try {
        await api.power(action, AbortSignal.any([signal, AbortSignal.timeout(10_000)]));
        acknowledged = true;
      } catch (error) {
        if (signal.aborted) return;
        if (error instanceof ApiError && [400, 401, 403, 404, 405].includes(error.status)) {
          update({ kind: 'rejected', error });
          return;
        }
      }

      update({ kind: 'waiting-for-offline', acknowledged });
      const deadline = Date.now() + recoveryTimeoutMs;
      let observedOffline = false;
      while (!signal.aborted && Date.now() < deadline) {
        await new Promise<void>((resolve) => window.setTimeout(resolve, probeIntervalMs));
        if (signal.aborted || Date.now() >= deadline) break;

        const connection = await probeConnection(signal);
        if (signal.aborted || Date.now() >= deadline) break;
        if (connection === 'offline' && !observedOffline) {
          observedOffline = true;
          update({ kind: 'waiting-for-recovery' });
        } else if (connection === 'online' && observedOffline) {
          update({ kind: 'recovered', acknowledged, finishedAt: Date.now() });
          return;
        }
      }
      update({ kind: 'unknown', observedOffline, finishedAt: Date.now() });
    } finally {
      if (active.current?.controller === controller) active.current = null;
    }
  }

  return {
    operation,
    pending,
    start,
    requestLogin() {
      if (!active.current) setOperation((previous) => previous && { ...previous, loginRequested: true });
    },
  };
}
