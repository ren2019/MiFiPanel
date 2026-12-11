import type { BatteryInfo, BatteryState, CarrierReading, Dashboard, SourceFreshness } from '../types';

export const diagnosticMetrics = {
  battery: { label: ['电量', 'Battery level'], unit: '%', source: 'battery' },
  'battery-power': { label: ['电池功率', 'Battery power'], unit: 'W', source: 'battery' },
  'battery-temp': { label: ['电池温度', 'Battery temperature'], unit: '°C', source: 'battery' },
  'wan-down': { label: ['WAN 下行', 'WAN download'], unit: 'Mbps', source: 'wan' },
  'wan-up': { label: ['WAN 上行', 'WAN upload'], unit: 'Mbps', source: 'wan' },
  sinr: { label: ['SINR', 'SINR'], unit: 'dB', source: 'radio' },
  rsrp: { label: ['RSRP', 'RSRP'], unit: 'dBm', source: 'radio' },
  rsrq: { label: ['RSRQ', 'RSRQ'], unit: 'dB', source: 'radio' },
  'modem-temp': { label: ['基带温度', 'Modem temperature'], unit: '°C', source: 'modem' },
  cpu: { label: ['CPU 使用率', 'CPU usage'], unit: '%', source: 'cpu' },
} as const;

export const diagnosticWindows = [5, 15, 30, 60] as const;
export type DiagnosticWindow = (typeof diagnosticWindows)[number];
export type DiagnosticMetric = keyof typeof diagnosticMetrics;
type RadioMetric = 'sinr' | 'rsrp' | 'rsrq';
type DeviceMetric = Exclude<DiagnosticMetric, RadioMetric>;
type DiagnosticSource = (typeof diagnosticMetrics)[DiagnosticMetric]['source'];
type DiagnosticQuality = 'valid' | 'missing' | 'stale' | 'unsupported';

export interface DiagnosticSample {
  metric: DiagnosticMetric;
  value: number | null;
  quality: DiagnosticQuality;
  source: DiagnosticSource;
  sampledAt: number | null;
  sourceAgeMs: number | null;
  receivedAt: number | null;
  observedAt: number;
  carrier: CarrierReading | null;
  batteryState: BatteryState | null;
}

interface RadioFrame {
  source: SourceFreshness | undefined;
  carriers: CarrierReading[];
  available: boolean;
  mode: string | null;
}

export interface DiagnosticFrame {
  observedAt: number;
  receivedAt: number | null;
  wan: boolean | null;
  device: Record<DeviceMetric, DiagnosticSample>;
  radio: RadioFrame;
}

export interface DiagnosticEvent {
  id: string;
  observedAt: number;
  label: string;
  englishLabel: string;
  level: 'info' | 'warning' | 'recovery';
}

export interface DiagnosticHistory {
  frames: DiagnosticFrame[];
  events: DiagnosticEvent[];
}

const minute = 60_000;
export const diagnosticsCadence = 5_000;
export const emptyDiagnosticHistory: DiagnosticHistory = { frames: [], events: [] };

export function isRadioMetric(metric: DiagnosticMetric): metric is RadioMetric {
  return metric === 'sinr' || metric === 'rsrp' || metric === 'rsrq';
}

export function carrierKey(carrier: CarrierReading): string {
  return [carrier.radio, carrier.role === '主载波' ? 'PCC' : 'SCC', carrier.band, carrier.channel ?? '?', carrier.pci ?? '?'].join('/');
}

function batteryPower(battery: BatteryInfo | undefined): number | null {
  const voltage = battery?.voltage_mv;
  const current = battery?.current_ma;
  return voltage != null && voltage > 0 && current != null ? voltage * current / 1_000_000 : null;
}

function toMbps(bytesPerSecond: number | null | undefined): number | null {
  return bytesPerSecond != null && bytesPerSecond >= 0 ? bytesPerSecond * 8 / 1_000_000 : null;
}

function sample(metric: DiagnosticMetric, value: number | null | undefined, times: Pick<DiagnosticSample, 'receivedAt' | 'observedAt'>,
  details: { source?: SourceFreshness; unsupported?: boolean; carrier?: CarrierReading | null; batteryState?: BatteryState | null } = {}): DiagnosticSample {
  const number = value != null && Number.isFinite(value) ? value : null;
  const quality = details.unsupported ? 'unsupported' : details.source?.stale ? 'stale' : number == null ? 'missing' : 'valid';
  return {
    receivedAt: times.receivedAt, observedAt: times.observedAt, metric, value: quality === 'unsupported' ? null : number, quality,
    source: diagnosticMetrics[metric].source, sampledAt: details.source?.sampled_at_ms ?? null,
    sourceAgeMs: details.source?.age_ms ?? null,
    carrier: details.carrier ?? null, batteryState: details.batteryState ?? null,
  };
}

export function diagnosticFrame(dashboard: Dashboard | null, observedAt: number): DiagnosticFrame {
  const receivedAt = dashboard ? observedAt : null;
  const times = { receivedAt, observedAt };
  const battery = dashboard?.battery;
  const batteryDetails = { batteryState: battery?.state, source: dashboard?.sources?.battery };
  const speedDetails = { source: dashboard?.sources?.speed };
  return {
    ...times,
    wan: dashboard?.sources?.wan?.stale ? null : dashboard?.wan_up ?? null,
    device: {
      battery: sample('battery', battery?.percent, times, batteryDetails),
      'battery-power': sample('battery-power', batteryPower(battery), times, batteryDetails),
      'battery-temp': sample('battery-temp', battery?.temperature_c, times, batteryDetails),
      'wan-down': sample('wan-down', toMbps(dashboard?.speed?.rx_bps), times, speedDetails),
      'wan-up': sample('wan-up', toMbps(dashboard?.speed?.tx_bps), times, speedDetails),
      'modem-temp': sample('modem-temp', dashboard?.thermal?.modem, times, {
        source: dashboard?.sources?.modem, unsupported: dashboard?.thermal?.modem_supported === false,
      }),
      cpu: sample('cpu', dashboard?.cpu?.usage, times, { source: dashboard?.sources?.cpu }),
    },
    radio: {
      source: dashboard?.sources?.signal,
      carriers: dashboard?.signal?.carriers?.filter((carrier) => carrier.radio === 'NR') ?? [],
      available: dashboard?.signal?.network_type != null || Boolean(dashboard?.signal?.carriers?.length),
      mode: dashboard?.signal?.network_type ?? null,
    },
  };
}

export function diagnosticSample(frame: DiagnosticFrame, metric: DiagnosticMetric, band: string | null = null): DiagnosticSample {
  if (!isRadioMetric(metric)) return frame.device[metric];
  const candidates = band ? frame.radio.carriers.filter((carrier) => carrier.band === band) : frame.radio.carriers;
  const carrier = candidates.find((entry) => entry.role === '主载波') ?? (band ? candidates[0] : undefined);
  return sample(metric, carrier?.[metric], frame, {
    source: frame.radio.source,
    carrier,
    unsupported: !carrier && frame.radio.available && !frame.radio.source?.stale,
  });
}

function changes(previous: DiagnosticFrame, frame: DiagnosticFrame): DiagnosticEvent[] {
  const list: DiagnosticEvent[] = [];
  const add = (id: string, label: string, englishLabel: string, level: DiagnosticEvent['level'] = 'info') => {
    list.push({ id: `${frame.observedAt}-${id}`, label, englishLabel, level, observedAt: frame.observedAt });
  };
  if (frame.receivedAt == null) {
    if (previous.receivedAt != null) add('device', '设备采集中断', 'Device readings interrupted', 'warning');
    return list;
  }
  if (previous.receivedAt == null) {
    add('device', '设备采集恢复', 'Device readings resumed', 'recovery');
    return list;
  }
  if (previous.wan != null && frame.wan != null && previous.wan !== frame.wan) {
    if (frame.wan) add('wan', '移动网络恢复', 'Cellular connection restored', 'recovery');
    else add('wan', '移动网络掉线', 'Cellular connection lost', 'warning');
  }
  const beforePower = previous.device.battery.batteryState;
  const afterPower = frame.device.battery.batteryState;
  if (beforePower && afterPower && beforePower !== afterPower) add('power', '电池状态变化', 'Battery state changed');

  const wasRadioReady = previous.radio.available && !previous.radio.source?.stale;
  const radioReady = frame.radio.available && !frame.radio.source?.stale;
  if (wasRadioReady !== radioReady) {
    if (radioReady) add('radio', '无线采集恢复', 'Radio readings resumed', 'recovery');
    else add('radio', '无线读数缺测或过期', 'Radio readings missing or out of date', 'warning');
  }
  const radioTime = frame.radio.source?.sampled_at_ms;
  if (wasRadioReady && radioReady && (radioTime == null || previous.radio.source?.sampled_at_ms !== radioTime)) {
    if (previous.radio.mode && frame.radio.mode && previous.radio.mode !== frame.radio.mode) add('mode', '蜂窝制式变化', 'Cellular network type changed');
    const before = previous.radio.carriers.map(carrierKey).sort().join(',');
    const after = frame.radio.carriers.map(carrierKey).sort().join(',');
    if (before !== after) add('carrier', '小区或载波变化', 'Cell or carrier changed');
  }
  return list;
}

function lastMatchingFrame(frames: DiagnosticFrame[], matches: (frame: DiagnosticFrame) => boolean): DiagnosticFrame | undefined {
  for (let index = frames.length - 1; index >= 0; index--) {
    if (matches(frames[index])) return frames[index];
  }
}

function retainNewestSources(frames: DiagnosticFrame[], frame: DiagnosticFrame): DiagnosticFrame {
  let { radio, device } = frame;
  const radioTime = radio.source?.sampled_at_ms;
  if (radio.source && radioTime != null) {
    const previous = lastMatchingFrame(frames, (entry) => entry.radio.source?.sampled_at_ms != null);
    const previousTime = previous?.radio.source?.sampled_at_ms;
    if (previous && previous.radio.source && previousTime != null && radioTime <= previousTime) {
      const source = previous.radio.source;
      radio = {
        ...previous.radio,
        source: {
          ...source,
          age_ms: source.age_ms == null ? null : source.age_ms + frame.observedAt - previous.observedAt,
          stale: radioTime < previousTime || source.stale || radio.source.stale,
        },
      };
    }
  }
  for (const entry of Object.values(frame.device)) {
    const { metric } = entry;
    if (entry.sampledAt == null || isRadioMetric(metric)) continue;
    const previous = lastMatchingFrame(frames, (earlier) => earlier.device[metric].sampledAt != null)?.device[metric];
    if (!previous || previous.sampledAt == null || entry.sampledAt > previous.sampledAt) continue;
    const stale = entry.sampledAt < previous.sampledAt || entry.quality === 'stale' || previous.quality === 'stale';
    device = { ...device, [metric]: {
      ...previous,
      receivedAt: frame.receivedAt,
      observedAt: frame.observedAt,
      quality: entry.quality === 'unsupported' ? 'unsupported' : stale ? 'stale' : previous.quality,
      value: entry.quality === 'unsupported' ? null : previous.value,
      sourceAgeMs: previous.sourceAgeMs == null ? null : previous.sourceAgeMs + frame.observedAt - previous.observedAt,
    } };
  }
  return { ...frame, radio, device };
}

export function recordDiagnosticFrame(history: DiagnosticHistory, frame: DiagnosticFrame): DiagnosticHistory {
  const previous = history.frames.at(-1);
  if (previous && (frame.observedAt <= previous.observedAt || (previous.receivedAt == null && frame.receivedAt == null))) return history;
  const midnight = new Date(frame.observedAt).setHours(0, 0, 0, 0);
  const accepted = retainNewestSources(history.frames, frame);
  return {
    frames: [...history.frames.filter((entry) => entry.observedAt >= frame.observedAt - 60 * minute), accepted],
    events: [...history.events.filter((event) => event.observedAt >= midnight), ...(previous ? changes(previous, accepted) : [])],
  };
}

export function diagnosticRange(end: number, minutes: DiagnosticWindow) {
  return { from: end - minutes * minute, to: end };
}

export function diagnosticSeries(frames: DiagnosticFrame[], metric: DiagnosticMetric, band: string | null = null): DiagnosticSample[] {
  const series: DiagnosticSample[] = [];
  const seen = new Set<string>();
  for (const frame of frames) {
    const entry = diagnosticSample(frame, metric, band);
    if (entry.sampledAt != null) {
      const key = `${entry.sampledAt}:${entry.quality}:${entry.carrier ? carrierKey(entry.carrier) : ''}`;
      if (seen.has(key)) continue;
      seen.add(key);
    }
    series.push(entry);
  }
  return series;
}
