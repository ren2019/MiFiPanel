import type { Translate } from './locale';

export const tabs = ['status', 'sms', 'diagnostics', 'management', 'settings'] as const;
export const devicePages = ['devices', 'connection', 'signal', 'traffic', 'wifi', 'clients', 'backend', 'terminal', 'power', 'speed', 'bands'] as const;
export const supportPages = ['widgets', 'lockscreen', 'guide', 'language', 'feedback', 'privacy'] as const;

export type Tab = typeof tabs[number];
export type DevicePage = typeof devicePages[number];
export type SupportPage = typeof supportPages[number];
export type Route = Tab | DevicePage | SupportPage | 'health' | 'charge' | 'appearance';

export function routeHref(route: Route): string {
  return `#/${route}`;
}

export function readRoute(): Route {
  const route = location.hash.slice(2);
  if (route === 'discover') return 'management';
  return [...tabs, ...devicePages, ...supportPages, 'health' as const, 'charge' as const, 'appearance' as const].find((item) => item === route) ?? 'status';
}

export function isDevicePage(route: Route): route is DevicePage {
  return devicePages.some((page) => page === route);
}

export const privatePageTitles: Partial<Record<Route, (t: Translate) => string>> = {
  sms: (t) => t('短信', 'Device SIM messages'),
  charge: (t) => t('充电控制', 'Charge control'),
  management: (t) => t('管理', 'Management'),
  traffic: (t) => t('流量管理', 'Data usage'),
  wifi: (t) => t('Wi-Fi 管理', 'Wi-Fi management'),
  clients: (t) => t('连入设备', 'Connected devices'),
  terminal: (t) => t('SSH 终端', 'SSH terminal'),
  power: (t) => t('重启与关机', 'Restart and shutdown'),
  bands: (t) => t('蜂窝模式与锁定', 'Cellular modes and locks'),
  speed: (t) => t('网速测试', 'Speed test'),
  backend: (t) => t('设备后台', 'Device admin'),
};

export function requiresDevice(page: Route): boolean {
  return page === 'status' || page === 'diagnostics' || page === 'health' || Boolean(privatePageTitles[page])
    || (isDevicePage(page) && page !== 'devices');
}

export function activeTab(page: Route): Tab {
  const tab = tabs.find((id) => page === id);
  if (tab) return tab;
  if (page === 'connection') return 'diagnostics';
  if (page === 'signal' || page === 'health' || page === 'charge') return 'status';
  if (isDevicePage(page) && page !== 'devices') return 'management';
  return 'settings';
}
