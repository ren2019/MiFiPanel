import { useEffect, useState } from 'react';
import type { ConnectionState, Dashboard } from '../types';
import { diagnosticFrame, emptyDiagnosticHistory, recordDiagnosticFrame } from './history';

export function useDiagnosticHistory(dashboard: Dashboard | null, receivedAt: number | null, connection: ConnectionState) {
  const [history, setHistory] = useState(emptyDiagnosticHistory);
  const [readingBeforeEntry] = useState(dashboard);

  useEffect(() => {
    if (connection === 'error') {
      const frame = diagnosticFrame(null, Date.now());
      setHistory((previous) => previous.frames.length ? recordDiagnosticFrame(previous, frame) : previous);
    } else if (connection === 'online' && dashboard && dashboard !== readingBeforeEntry && receivedAt != null) {
      const frame = diagnosticFrame(dashboard, receivedAt);
      setHistory((previous) => recordDiagnosticFrame(previous, frame));
    }
  }, [connection, dashboard, readingBeforeEntry, receivedAt]);

  return history;
}
