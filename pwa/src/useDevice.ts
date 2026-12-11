import { LocalizedError, localizeError, useLocale } from './locale';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError, getAddress, getToken, login, logout, setAddress, onSessionChange, renewScope } from './api';
import { readTopFlow } from './datad';
import { demoClients, demoDashboard, isDemo, setDemo } from './demo';
import { normalizeClients, normalizeDashboard } from './normalize';
import { backendFor, matchesDeviceProfile, readProfiles, rememberProfile, type ListedDevice } from './profiles';
import type { ClientInfo, ConnectionState, Dashboard } from './types';

export interface RatePoint {
  t: number;
  rx: number | null;
  tx: number | null;
}

interface Reading {
  dashboard: Dashboard;
  clients: ClientInfo[];
  updatedAt: number;
}

function currentSession(version = 0, error: LocalizedError | null = null) {
  const demo = isDemo();
  const address = getAddress();
  return { address, backend: demo ? 'openui' as const : backendFor(address), demo, hasSession: demo || getToken() !== null, version, error };
}

function hasDashboardReadings({ battery, cpu, speed, data_usage, signal, thermal, wan_up }: Dashboard): boolean {
  return [
    wan_up, cpu?.usage, thermal?.cpu, thermal?.modem, thermal?.battery,
    signal?.rsrp, signal?.rsrq, signal?.sinr, signal?.band, signal?.network_type, signal?.operator, signal?.pci,
    ...Object.values(battery ?? {}),
    ...Object.values(speed ?? {}),
    ...Object.values(thermal?.zones ?? {}),
    ...[data_usage?.day, data_usage?.month, data_usage?.total].flatMap((period) => Object.values(period ?? {})),
  ].some((value) => value != null) || (signal?.carriers?.length ?? 0) > 0;
}

export function useDevice({ publicOnly = false, minimumSpacing = 0, paused = false, signedInPage = false } = {}) {
  const { t } = useLocale();
  const [session, setSession] = useState(() => currentSession());
  const [connection, setConnection] = useState<ConnectionState>(() => !session.demo && (session.address === null || session.backend !== 'openui' && !session.hasSession) ? 'disconnected' : 'connecting');
  const [publicReading, setPublicReading] = useState<Reading | null>(null);
  const [privateReading, setPrivateReading] = useState<Reading | null>(null);
  const [history, setHistory] = useState<RatePoint[]>([]);
  const [error, setError] = useState<Error | null>(null);
  const [authMode, setAuthMode] = useState<'openui' | 'zte' | null>(null);
  const inFlight = useRef<{ controller: AbortController; read: Promise<void> } | null>(null);
  const lastStarted = useRef<{ address: string | null; demo: boolean; at: number } | null>(null);

  const sessionVersion = useRef(0);
  const addressRef = useRef(session.address);
  const privateAccess = session.hasSession && (session.backend === 'openui' ? !publicOnly : signedInPage);
  const canRead = session.demo || session.address !== null && (session.backend === 'openui' || privateAccess);
  const remainingDelay = useCallback(() => {
    const started = lastStarted.current;
    return started?.address === session.address && started.demo === session.demo
      ? Math.max(0, minimumSpacing - (performance.now() - started.at)) : 0;
  }, [minimumSpacing, session.address, session.demo]);

  useEffect(() => onSessionChange((message) => {
    const version = ++sessionVersion.current;
    inFlight.current?.controller.abort();
    setPrivateReading(null);
    setHistory([]);
    const next = currentSession(version, message);
    if (next.address !== addressRef.current || next.backend !== 'openui') {
      setPublicReading(null);
      setAuthMode(null);
    }
    addressRef.current = next.address;
    setConnection(!next.demo && (next.address === null || next.backend !== 'openui' && !next.hasSession) ? 'disconnected' : 'connecting');
    setError(null);
    setSession(next);
  }), []);

  const refresh = useCallback(async () => {
    if (!canRead) return;
    if (paused) throw new LocalizedError('电源操作进行中，请等待设备恢复。', 'A power operation is in progress. Wait for the device to come back.');
    if (document.visibilityState !== 'visible' || session.version !== sessionVersion.current) return;
    if (inFlight.current) return inFlight.current.read;
    if (session.address !== getAddress() || session.demo !== isDemo()) return;
    if (remainingDelay() > 0) return;

    lastStarted.current = { address: session.address, demo: session.demo, at: performance.now() };
    const controller = new AbortController();
    const { signal } = controller;
    const read = Promise.resolve().then(async () => {
      const timeout = window.setTimeout(() => controller.abort(new LocalizedError('读取超时，请重试', 'Reading timed out. Try again.')), 10_000);
      try {
        let dashboard: Dashboard;
        let clients: ClientInfo[] = [];
        if (session.demo) {
          dashboard = demoDashboard();
          clients = demoClients();
        } else if (session.backend === 'datad') {
          ({ dashboard, clients } = readTopFlow(await api.datadState(signal)));
        } else if (privateAccess) {
          const [raw, rawClients] = await Promise.all([
            api.dashboard(signal),
            api.clients(signal).catch(() => undefined),
          ]);
          dashboard = normalizeDashboard(raw, undefined, 'private');
          clients = normalizeClients(rawClients);
        } else {
          const raw = await api.publicDashboard(signal);
          dashboard = normalizeDashboard(raw);
          if (raw.auth_mode === 'openui' || raw.auth_mode === 'zte') setAuthMode(raw.auth_mode);
        }
        signal.throwIfAborted();
        const updatedAt = Date.now();
        const reading = { dashboard, clients, updatedAt };
        if (privateAccess || session.demo) setPrivateReading(reading);
        else setPublicReading(reading);
        const speed = dashboard.sources?.speed?.stale ? null : dashboard.speed;
        setHistory((prev) => [...prev.slice(-59), {
          t: updatedAt, rx: speed?.rx_bps ?? null, tx: speed?.tx_bps ?? null,
        }]);
        setConnection('online');
        setError(null);
      } catch (cause) {
        if (signal.reason?.name === 'AbortError' || (cause instanceof Error && cause.name === 'AbortError')) return;
        setConnection('error');
        setError(cause instanceof Error ? cause : new LocalizedError('读取失败', 'Could not read from the device'));
        throw cause;
      } finally {
        window.clearTimeout(timeout);
        controller.abort();
        inFlight.current = null;
      }
    });
    inFlight.current = { controller, read };
    return read;
  }, [canRead, paused, privateAccess, remainingDelay, session]);

  const selectDevice = useCallback(async (target: ListedDevice, signal: AbortSignal) => {
    const { address } = target;
    const previous = getAddress();
    const reading = target.backend === 'openui' ? await api.publicDashboard(signal, address) : null;
    signal.throwIfAborted();
    if (!readProfiles(getAddress()).some((profile) => matchesDeviceProfile(profile, target))) {
      throw new ApiError('该设备已移除、替换或更改地址，请重新选择。', 'This device was removed, replaced, or given a new address. Select it again.');
    }
    const dashboard = target.backend === 'openui' ? normalizeDashboard(reading) : null;
    if (dashboard && !hasDashboardReadings(dashboard)) throw new ApiError('该地址未返回可读取的 OpenUI 设备状态。', 'This address did not return readable OpenUI device status.');
    if (previous !== null && previous !== address) rememberProfile(previous);
    setDemo(false);
    setAddress(address);
    if (dashboard) {
      setPublicReading({ dashboard, clients: [], updatedAt: Date.now() });
      setAuthMode(reading?.auth_mode === 'openui' || reading?.auth_mode === 'zte' ? reading.auth_mode : null);
      setConnection('online');
    }
  }, []);

  const clearSelection = useCallback(() => {
    const demo = isDemo();
    setDemo(false);
    if (getAddress() !== null) setAddress(null);
    else if (demo) renewScope();
  }, []);

  const connectDemo = useCallback(() => {
    setDemo(true);
    setPublicReading(null);
    setAuthMode(null);
    renewScope();
  }, []);

  const disconnect = useCallback(() => {
    if (isDemo()) {
      setDemo(false);
      renewScope();
    } else {
      logout();
    }
  }, []);

  useEffect(() => {
    if (paused || !canRead) return;
    let active = true;
    let next: number | undefined;
    const tick = () => {
      if (!active || document.visibilityState !== 'visible') return;
      const pending = inFlight.current;
      if (pending?.controller.signal.aborted) {
        // Wait for the canceled read before starting the new page/session.
        void pending.read.catch(() => {}).then(tick);
      } else {
        void refresh().catch(() => {}).finally(() => {
          if (!minimumSpacing || !active || document.visibilityState !== 'visible') return;
          window.clearTimeout(next);
          next = window.setTimeout(tick, Math.max(1, Math.ceil(remainingDelay())));
        });
      }
    };
    const interrupt = () => inFlight.current?.controller.abort();
    const visibility = () => {
      if (document.visibilityState === 'visible') tick();
      else interrupt();
    };
    const offline = () => {
      interrupt();
      setConnection('error');
      setError(new LocalizedError('网络已断开', 'Network connection lost'));
    };
    // Delay the first request until React StrictMode finishes its rehearsal.
    const initial = window.setTimeout(tick, 0);
    const timer = minimumSpacing ? undefined : window.setInterval(tick, session.demo ? 2_000 : 15_000);
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('online', tick);
    window.addEventListener('offline', offline);
    return () => {
      active = false;
      window.clearTimeout(initial);
      window.clearInterval(timer);
      window.clearTimeout(next);
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('online', tick);
      window.removeEventListener('offline', offline);
      interrupt();
    };
  }, [canRead, minimumSpacing, paused, refresh, remainingDelay, session.demo]);

  const reading = session.demo || privateAccess ? privateReading ?? publicReading : publicReading;
  return {
    connection,
    hasSession: session.hasSession,
    sessionVersion: session.version,
    sessionError: session.error && localizeError(session.error, t, ''),
    demo: session.demo,
    authMode,
    backend: session.backend,
    dashboard: reading?.dashboard ?? null,
    deviceHostname: privateReading?.dashboard.device?.hostname,
    clients: reading?.clients ?? [],
    history,
    error: error && localizeError(error, t, ''),
    updatedAt: reading?.updatedAt ?? null,
    address: session.address,
    selectDevice,
    clearSelection,
    connect: login,
    connectDemo,
    disconnect,
    refresh,
  };
}
