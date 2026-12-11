import type { Locale } from './locale';
import type { BatteryState, Dashboard, SourceFreshness } from './types';

export type WarningPlacement = 'status' | 'health' | 'management';
type WarningLevel = 'warning' | 'error';
type Assessment = { state: 'normal' | 'unknown' } | { state: 'active'; level: WarningLevel; message: string };

export function sourceLabel(source?: SourceFreshness, failed = false, locale: Locale = 'zh-CN'): string {
  const age = source?.age_ms;
  const time = source?.sampled_at_ms;
  if (locale === 'en') {
    return [
      failed || source?.stale ? 'Previous reading' : null,
      time != null ? `Sampled at ${new Date(time).toLocaleTimeString(locale)}` : null,
      age != null ? `Sample was ${Math.floor(age / 1000).toLocaleString(locale)} s old at response` : null,
    ].filter(Boolean).join(' · ');
  }
  return [
    failed || source?.stale ? '旧读数' : null,
    time != null ? `采集于 ${new Date(time).toLocaleTimeString(locale)}` : null,
    age != null ? `响应时距采集 ${Math.floor(age / 1000).toLocaleString(locale)} 秒` : null,
  ].filter(Boolean).join(' · ');
}

export function reading(value: string | null | undefined, source?: SourceFreshness, failed = false, locale: Locale = 'zh-CN'): string {
  if (value == null || value === '—') return locale === 'en' ? 'No reading' : '缺测';
  return source?.stale || failed ? `${value} · ${locale === 'en' ? 'Previous reading' : '旧读数'}` : value;
}

export const batteryStateText: Record<BatteryState, [string, string]> = {
  charging: ['正在充电', 'Charging'],
  discharging: ['放电中', 'Discharging'],
  full: ['已充满', 'Fully charged'],
  not_charging: ['未充电', 'Not charging'],
};

const normal: Assessment = { state: 'normal' };
const unknown: Assessment = { state: 'unknown' };

function threshold(value: number, warning: boolean, critical: boolean, messages: [[string, string], [string, string]], unit: string, locale: Locale): Assessment {
  if (!warning) return normal;
  return {
    state: 'active',
    level: critical ? 'error' : 'warning',
    message: locale === 'en'
      ? `${messages[critical ? 1 : 0][1]} (${value.toLocaleString(locale)}${unit})`
      : `${messages[critical ? 1 : 0][0]}（${value.toLocaleString(locale)}${unit}）`,
  };
}

const rules = [
  { id: 'battery-low', placement: 'status', recovery: ['电量告警已解除', 'Battery alert cleared'], assess(data: Dashboard, failed: boolean, locale: Locale): Assessment {
    const battery = data.battery;
    if (failed || data.sources?.battery?.stale || battery?.percent == null || battery.charging == null) return unknown;
    if (battery.charging) return normal;
    return threshold(battery.percent, battery.percent <= 15, battery.percent <= 5, [['电量偏低', 'Low battery'], ['电量严重不足', 'Critically low battery']], '%', locale);
  } },
  { id: 'battery-hot', placement: 'status', recovery: ['电池温度已恢复正常', 'Battery temperature is back to normal'], assess(data: Dashboard, failed: boolean, locale: Locale): Assessment {
    const temperature = data.battery?.temperature_c;
    if (failed || data.sources?.battery?.stale || temperature == null) return unknown;
    return threshold(temperature, temperature >= 45, temperature >= 50, [['电池温度过高', 'High battery temperature'], ['电池温度严重过高', 'Critical battery temperature']], '°C', locale);
  } },
  { id: 'cpu-hot', placement: 'health', recovery: ['CPU 温度已恢复正常', 'CPU temperature is back to normal'], assess(data: Dashboard, failed: boolean, locale: Locale): Assessment {
    const temperature = data.thermal?.cpu;
    if (failed || data.sources?.thermal?.stale || temperature == null) return unknown;
    return threshold(temperature, temperature >= 75, temperature >= 90, [['CPU 温度偏高', 'High CPU temperature'], ['CPU 温度严重过高', 'Critical CPU temperature']], '°C', locale);
  } },
  { id: 'charge-control', placement: 'management', recovery: ['充电控制已恢复正常', 'Charge control is working again'], assess(data: Dashboard, failed: boolean, locale: Locale): Assessment {
    if (failed || data.access !== 'private' || data.charge_control_error === undefined) return unknown;
    return data.charge_control_error
      ? { state: 'active', level: 'error', message: `${locale === 'en' ? 'Charge control failed' : '充电控制失败'} · ${data.charge_control_error}` }
      : normal;
  } },
] satisfies { id: string; placement: WarningPlacement; recovery: [string, string]; assess: (data: Dashboard, failed: boolean, locale: Locale) => Assessment }[];

export function assessWarnings(data: Dashboard | null, failed: boolean, locale: Locale = 'zh-CN') {
  return rules.map(({ assess, recovery, ...rule }) => ({
    ...rule, recovery: recovery[locale === 'en' ? 1 : 0], ...(data ? assess(data, failed, locale) : unknown),
  }));
}
