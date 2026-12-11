import type { CarrierReading } from './types';
import type { Locale, Translate } from './locale';

export function formatNumber(value: number, locale: Locale, digits?: number): string {
  return value.toLocaleString(locale, digits === undefined ? undefined : {
    minimumFractionDigits: digits, maximumFractionDigits: digits,
  });
}

export function formatBytes(bytes?: number | null, digits = 1, locale: Locale = 'zh-CN'): string {
  if (bytes == null || !Number.isFinite(bytes)) return '—';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = Math.max(0, bytes);
  let i = 0;
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024;
    i += 1;
  }
  return `${formatNumber(value, locale, i === 0 ? 0 : digits)} ${units[i]}`;
}

export function trafficTotal(period: { rx_bytes?: number | null; tx_bytes?: number | null } | null | undefined) {
  if (period?.rx_bytes == null || period.tx_bytes == null) return null;
  return period.rx_bytes + period.tx_bytes;
}

export function formatBps(bps?: number | null, locale: Locale = 'zh-CN'): string {
  if (bps == null || !Number.isFinite(bps)) return '—';
  const bits = bps * 8;
  if (bits >= 1e9) return `${formatNumber(bits / 1e9, locale, 2)} Gbps`;
  if (bits >= 1e6) return `${formatNumber(bits / 1e6, locale, 1)} Mbps`;
  if (bits >= 1e3) return `${formatNumber(bits / 1e3, locale, 0)} Kbps`;
  return `${formatNumber(bits, locale, 0)} bps`;
}

export function formatTemp(c?: number | null, locale: Locale = 'zh-CN'): string {
  return c == null || !Number.isFinite(c) ? '—' : `${formatNumber(c, locale, 1)}°C`;
}

export function formatUptime(seconds?: number | null, locale: Locale = 'zh-CN'): string {
  if (seconds == null || !Number.isFinite(seconds)) return '—';
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (locale === 'en') {
    if (d > 0) return `${formatNumber(d, locale)}d ${formatNumber(h, locale)}h`;
    if (h > 0) return `${h}h ${m}m`;
    return `${m}m`;
  }
  if (d > 0) return `${formatNumber(d, locale)} 天 ${h} 小时`;
  if (h > 0) return `${h} 小时 ${m} 分`;
  return `${m} 分钟`;
}

export function formatClock(ts: number | null, locale: Locale = 'zh-CN'): string {
  if (ts == null) return locale === 'en' ? 'No reading yet' : '尚未读取';
  return new Date(ts).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export function carrierRoleLabel(role: CarrierReading['role'], t: Translate): string {
  return role === '主载波' ? t('主载波', 'Primary carrier') : t('辅载波', 'Secondary carrier');
}

export function signalLabel(rsrp?: number | null, locale: Locale = 'zh-CN'): { text: string; level: number } {
  if (rsrp == null) return { text: locale === 'en' ? 'Unknown' : '未知', level: 0 };
  if (rsrp >= -80) return { text: locale === 'en' ? 'Excellent' : '极佳', level: 4 };
  if (rsrp >= -90) return { text: locale === 'en' ? 'Good' : '良好', level: 3 };
  if (rsrp >= -100) return { text: locale === 'en' ? 'Fair' : '一般', level: 2 };
  if (rsrp >= -110) return { text: locale === 'en' ? 'Weak' : '较弱', level: 1 };
  return { text: locale === 'en' ? 'Very weak' : '很差', level: 0 };
}

export function batteryHint(percent?: number | null, charging?: boolean | null): string {
  if (percent == null) return '设备未提供电量';
  if (charging && percent >= 100) return '已充满';
  if (charging) return percent >= 80 ? '充电后段' : '正在充电';
  if (percent <= 20) return '电量偏低';
  return '使用中';
}

export function formatBpsShort(bps?: number | null, locale: Locale = 'zh-CN'): string {
  if (bps == null || !Number.isFinite(bps)) return '—';
  const mbps = (bps * 8) / 1e6;
  if (mbps >= 100) return `${formatNumber(mbps, locale, 0)}M`;
  if (mbps >= 10) return `${formatNumber(mbps, locale, 0)}M`;
  if (mbps >= 1) return `${formatNumber(mbps, locale, 1)}M`;
  return `${formatNumber(mbps * 1000, locale, 0)}K`;
}
