import { useEffect, useRef, useState } from 'react';
import { ApiError, api, localizeError } from '../api';
import { useLocale, type Translate } from '../locale';
import { normalizeDashboard } from '../normalize';
import type { Dashboard, SourceFreshness } from '../types';
import { readbackOutcome, type CellularAction, type ReadbackOutcome } from './cellular';

export type OperationDescription = [chinese: string, english: string];

type SettledWrite = { kind: 'readback'; action: CellularAction; description: OperationDescription; settledAt: number; interrupted: boolean };
type Operation =
  | { kind: 'sending'; description: OperationDescription }
  | { kind: 'rejected'; description: OperationDescription; error: ApiError }
  | SettledWrite;

type ReadResult = { outcome: ReadbackOutcome; dashboard: Dashboard } | { outcome: 'unavailable' };

function operationMessage(operation: Operation | null, offline: boolean, result: ReadResult | undefined, t: Translate) {
  if (!operation) return '';
  const [chinese, english] = operation.description;
  const zh = `「${chinese}」`;
  const en = `“${english}”`;
  switch (operation.kind) {
    case 'sending': return t(`正在提交${zh}…`, `Submitting ${en}…`);
    case 'rejected': return `${t(`设备拒绝${zh}。`, `The device rejected ${en}. `)}${localizeError(operation.error, t, '')}`;
    case 'readback':
      if (result?.outcome === 'matched') return t(`设备已回读${zh}的目标配置。`, `The device readback confirmed ${en}.`);
      if (offline) return t(`${zh}结果未知。管理连接已中断，恢复后可重新读取。`, `The outcome of ${en} is unknown. Read again once the management connection is restored.`);
      if (result?.outcome === 'different') return t(`设备新读数尚未确认${zh}的目标配置。`, `The latest device reading did not confirm ${en}.`);
      if (result?.outcome === 'missing') return t(`${zh}结果未知。新读数缺少目标配置字段，等待回读。`, `The outcome of ${en} is unknown. The latest reading omitted the requested settings. Waiting for readback.`);
      if (operation.interrupted || result?.outcome === 'unavailable') return t(`${zh}结果未知。请核对新的设备读数。`, `The outcome of ${en} is unknown. Check a new device reading.`);
      return t(`${zh}请求已提交，等待新的设备读数。`, `The request for ${en} was submitted. Waiting for a new device reading.`);
  }
}

async function readAfterWrite(operation: SettledWrite, signal: AbortSignal): Promise<ReadResult> {
  // The dashboard endpoint can serve a cached sample. Age is measured on the
  // device after this GET starts, so request start minus age bounds sample time.
  // Allow one millisecond for the device's integer age to round down.
  const startedAt = performance.now();
  const raw = await api.dashboard(signal);
  const dashboard = normalizeDashboard(raw, undefined, 'private');
  const source = dashboard.sources?.signal;
  if (source?.stale !== false || source.sampled_at_ms == null || source.age_ms == null
    || startedAt - source.age_ms - 1 <= operation.settledAt) return { outcome: 'unavailable' };
  return { outcome: readbackOutcome(operation.action, dashboard.signal?.cellular), dashboard };
}

export function useCellularOperation({ source, offline, refresh }: {
  source?: SourceFreshness;
  offline: boolean;
  refresh: () => Promise<void>;
}) {
  const { t } = useLocale();
  const [operation, setOperation] = useState<Operation | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [completed, setCompleted] = useState<{ operation: SettledWrite; attempt: number; result: ReadResult }>();
  const sending = useRef(false);
  const current = completed?.operation === operation && completed.attempt === attempt ? completed.result : undefined;
  const ttl = source?.ttl_ms ?? 1000;

  useEffect(() => {
    if (operation?.kind !== 'readback' || offline) return;
    const controller = new AbortController();
    // Wait out the existing signal cache before querying for the first time.
    const delay = Math.max(0, operation.settledAt + Math.min(ttl, 3_000) + 1 - performance.now());
    const timer = window.setTimeout(() => {
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]);
      void readAfterWrite(operation, signal).then(
        (result) => { if (!controller.signal.aborted) setCompleted({ operation, attempt, result }); },
        () => { if (!controller.signal.aborted) setCompleted({ operation, attempt, result: { outcome: 'unavailable' } }); },
      );
    }, delay);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [operation, offline, attempt, ttl]);

  function reread() {
    setAttempt((value) => value + 1);
    void refresh().catch(() => {});
  }

  async function write(action: CellularAction, description: OperationDescription) {
    if (sending.current || !window.confirm(t(
      `${description[0]}？连接可能短暂中断，请保留备用管理连接。`,
      `${description[1]}? The connection may briefly drop. Keep a backup management connection available.`,
    ))) return;
    sending.current = true;
    setOperation({ kind: 'sending', description });
    try {
      await api.updateCellular(action, AbortSignal.timeout(10_000));
      setOperation({ kind: 'readback', action, description, settledAt: performance.now(), interrupted: false });
    } catch (error) {
      if (error instanceof ApiError && [400, 401, 403, 404, 405].includes(error.status)) {
        setOperation({ kind: 'rejected', description, error });
      } else {
        setOperation({ kind: 'readback', action, description, settledAt: performance.now(), interrupted: true });
      }
    } finally {
      sending.current = false;
      void refresh().catch(() => {});
    }
  }

  const resolved = current?.outcome === 'matched' || current?.outcome === 'different';
  return {
    locked: operation?.kind === 'sending' || (operation?.kind === 'readback' && !resolved),
    feedback: operationMessage(operation, offline, current, t),
    readback: current && 'dashboard' in current ? current.dashboard : undefined,
    reread,
    write,
  };
}
