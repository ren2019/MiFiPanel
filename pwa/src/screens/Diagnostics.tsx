import { useLocale } from '../locale';
import type { Backend } from '../profiles';
import { useState } from 'react';
import { DiagnosticCsvConfirmation } from '../diagnostics/DiagnosticCsvConfirmation';
import { freezeDiagnosticCsv, type DiagnosticCsvSnapshot } from '../diagnostics/diagnosticCsv';
import { DiagnosticView } from '../diagnostics/DiagnosticView';
import { useDiagnosticHistory } from '../diagnostics/useDiagnosticHistory';
import type { ConnectionState, Dashboard } from '../types';

export function Diagnostics({ deviceName, connection, dashboard, updatedAt, refresh, demo, backend }: {
  deviceName: string;
  backend: Backend;
  connection: ConnectionState;
  dashboard: Dashboard | null;
  updatedAt: number | null;
  refresh: () => Promise<void>;
  demo: boolean;
}) {
  const { t } = useLocale();
  const datad = backend === 'datad';
  const diagnosticName = datad ? `${deviceName} · ${t('内置基带 · 5G', 'Integrated modem · 5G')}` : deviceName;
  const history = useDiagnosticHistory(dashboard, updatedAt, connection);
  const wan = connection === 'online' && !dashboard?.sources?.wan?.stale
    ? dashboard?.wan_up ?? null : null;
  const [exportSnapshot, setExportSnapshot] = useState<DiagnosticCsvSnapshot | null>(null);
  return (
    <>
      <DiagnosticView history={history} deviceName={diagnosticName} connection={connection} wan={wan} refresh={refresh} demo={demo}
        onExport={(selection) => setExportSnapshot(freezeDiagnosticCsv(selection, demo, datad ? 'integrated_5g' : undefined))} />
      {exportSnapshot && <DiagnosticCsvConfirmation snapshot={exportSnapshot} onClose={() => setExportSnapshot(null)} />}
    </>
  );
}
