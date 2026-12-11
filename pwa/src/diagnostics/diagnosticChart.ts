import { carrierKey, type DiagnosticMetric, type DiagnosticSample, type diagnosticRange } from './history';

export type ChartRange = ReturnType<typeof diagnosticRange>;
type Tone = 'good' | 'fair' | 'poor' | 'neutral';
interface Reference {
  limits: readonly number[];
  tones: readonly Tone[];
  labels: readonly string[];
  title?: string;
}

export const references: Partial<Record<DiagnosticMetric, Reference>> = {
  battery: { limits: [15, 30], tones: ['poor', 'fair', 'good'], labels: ['<15%', '15–30%', '>30%'] },
  'battery-power': {
    limits: [-3, -1.5, 0], tones: ['poor', 'fair', 'good', 'neutral'],
    labels: ['放电 ≥3 W', '放电 1.5–<3 W', '放电 <1.5 W'], title: '放电功率（试行）',
  },
  'battery-temp': {
    limits: [45, 50], tones: ['good', 'fair', 'poor'], labels: ['<45 °C', '45–<50 °C', '≥50 °C'], title: '电池高温参考',
  },
  sinr: { limits: [0, 13], tones: ['poor', 'fair', 'good'], labels: ['<0 dB', '0–<13 dB', '≥13 dB'], title: '无线经验参考' },
  rsrp: { limits: [-100, -90], tones: ['poor', 'fair', 'good'], labels: ['<−100 dBm', '−100–<−90 dBm', '≥−90 dBm'], title: '无线经验参考' },
  rsrq: { limits: [-20, -15], tones: ['poor', 'fair', 'good'], labels: ['<−20 dB', '−20–<−15 dB', '≥−15 dB'], title: '无线经验参考' },
  cpu: {
    limits: [50, 80], tones: ['good', 'fair', 'poor'], labels: ['<50%', '50–<80%', '≥80%'], title: '占用分档（试行）',
  },
};

export function sampleTone({ metric, quality, value, batteryState }: DiagnosticSample): Tone {
  if (quality !== 'valid' || value == null) return 'neutral';
  const reference = references[metric];
  if (!reference) return 'neutral';
  if (metric === 'battery') return value < 15 ? 'poor' : value <= 30 ? 'fair' : 'good';
  if (metric === 'battery-power') {
    if (batteryState !== 'discharging' || value >= 0) return 'neutral';
    return value <= -3 ? 'poor' : value <= -1.5 ? 'fair' : 'good';
  }
  const index = reference.limits.findIndex((limit) => value < limit);
  return index < 0 ? reference.tones[reference.tones.length - 1] : reference.tones[index];
}

const minimumDomains: Record<DiagnosticMetric, [number, number]> = {
  battery: [0, 100], 'battery-power': [-4, 4], 'battery-temp': [30, 55],
  'wan-down': [0, 10], 'wan-up': [0, 5], sinr: [-10, 25], rsrp: [-115, -75], rsrq: [-25, -10],
  'modem-temp': [30, 80], cpu: [0, 100],
};

export function chartDomain(metric: DiagnosticMetric, series: DiagnosticSample[]) {
  let [min, max] = minimumDomains[metric];
  for (const { quality, value } of series) {
    if (quality === 'valid' && value != null) {
      min = Math.min(min, value);
      max = Math.max(max, value);
    }
  }
  return { min, max };
}

export function chartPosition(at: number, { from, to }: ChartRange) {
  return Math.min(1, Math.max(0, (at - from) / (to - from)));
}

export function comparable(first: DiagnosticSample, second: DiagnosticSample) {
  return first.quality === 'valid' && second.quality === 'valid'
    && (first.carrier && carrierKey(first.carrier)) === (second.carrier && carrierKey(second.carrier))
    && first.batteryState === second.batteryState;
}
