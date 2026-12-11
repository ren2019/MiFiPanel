import { sampleTone } from './diagnosticChart';
import type { DiagnosticWindowSelection } from './DiagnosticView';
import { carrierKey, diagnosticMetrics, diagnosticSeries, type DiagnosticMetric } from './history';

type CsvCell = number | string | null;
const columns = [
  'record_type', 'metric', 'sample_time', 'receipt_time', 'value', 'unit', 'quality',
  'carrier', 'source', 'observed_time', 'reference_band', 'battery_state', 'event_level',
  'carrier_radio', 'carrier_role', 'carrier_band', 'carrier_channel', 'carrier_pci',
  'event_id', 'event_label', 'window_minutes', 'window_from', 'window_to',
  'coverage_from', 'coverage_to', 'selected_band', 'time_zone', 'simulated', 'link_scope',
] as const;
type CsvRow = { record_type: 'window' | 'sample' | 'event' } & Partial<Record<(typeof columns)[number], CsvCell>>;

interface CsvRange {
  readonly from: string;
  readonly to: string;
}

export interface DiagnosticCsvSnapshot {
  readonly minutes: DiagnosticWindowSelection['minutes'];
  readonly window: CsvRange;
  readonly coverage: CsvRange | null;
  readonly band: string | null;
  readonly timeZone: string;
  readonly simulated: boolean;
  readonly fileName: string;
  readonly csv: string;
}

function localTimestamp(at: number): string;
function localTimestamp(at: number | null): string | null;
function localTimestamp(at: number | null) {
  if (at == null) return null;
  const offset = -new Date(at).getTimezoneOffset();
  const hours = String(Math.floor(Math.abs(offset) / 60)).padStart(2, '0');
  const minutes = String(Math.abs(offset) % 60).padStart(2, '0');
  const local = new Date(at + offset * 60_000).toISOString().slice(0, -1);
  return `${local}${offset < 0 ? '-' : '+'}${hours}:${minutes}`;
}

function escapeCell(value: CsvCell | undefined) {
  const text = String(value ?? '');
  // Prefix spreadsheet formulas from text fields without changing signed numeric readings.
  const safe = typeof value === 'string' && /^(?:[\t\r\n]|\s*[=+\-@＝＋－＠])/u.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function freezeDiagnosticCsv(
  { range, minutes, band, history }: DiagnosticWindowSelection,
  simulated = false,
  linkScope?: 'integrated_5g',
): DiagnosticCsvSnapshot {
  const inWindow = ({ observedAt }: { observedAt: number }) => observedAt >= range.from && observedAt <= range.to;
  const frames = history.frames.filter(inWindow);
  const first = frames[0];
  const last = frames.at(-1);
  const window = { from: localTimestamp(range.from), to: localTimestamp(range.to) };
  const coverage = first && last ? { from: localTimestamp(first.observedAt), to: localTimestamp(last.observedAt) } : null;
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const rows: CsvRow[] = [{
    record_type: 'window',
    window_minutes: minutes, window_from: window.from, window_to: window.to,
    coverage_from: coverage?.from, coverage_to: coverage?.to,
    selected_band: band, time_zone: timeZone, simulated: String(simulated), link_scope: linkScope,
  }];

  const metrics = Object.keys(diagnosticMetrics).filter((key): key is DiagnosticMetric => Object.hasOwn(diagnosticMetrics, key));
  for (const metric of metrics) {
    for (const sample of diagnosticSeries(frames, metric, band)) {
      const { carrier, quality } = sample;
      rows.push({
        record_type: 'sample', metric, sample_time: localTimestamp(sample.sampledAt),
        receipt_time: localTimestamp(sample.receivedAt), observed_time: localTimestamp(sample.observedAt),
        value: quality === 'valid' || quality === 'stale' ? sample.value : null,
        unit: diagnosticMetrics[metric].unit, quality, carrier: carrier && carrierKey(carrier), source: sample.source,
        reference_band: quality === 'valid' ? sampleTone(sample) : null, battery_state: sample.batteryState,
        carrier_radio: carrier?.radio, carrier_role: carrier?.role, carrier_band: carrier?.band,
        carrier_channel: carrier?.channel, carrier_pci: carrier?.pci,
      });
    }
  }
  for (const event of history.events.filter(inWindow)) {
    rows.push({
      record_type: 'event', metric: 'session_event', observed_time: localTimestamp(event.observedAt),
      event_id: event.id, event_label: event.label, event_level: event.level,
    });
  }

  const exported = linkScope ? columns : columns.filter((column) => column !== 'link_scope');
  const header = exported.map(escapeCell).join(',');
  const records = rows.map((row) => exported.map((column) => escapeCell(row[column])).join(','));
  const csv = `\uFEFF${[header, ...records, ''].join('\r\n')}`;
  const stamp = new Date(range.to).toISOString().slice(0, 19).replaceAll(':', '-');
  return { minutes, window, coverage, band, timeZone, simulated, csv,
    fileName: `mifipanel-diagnostics-${minutes}min-${stamp}Z${simulated ? '-simulated' : ''}.csv` };
}
