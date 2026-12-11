import type { ClientInfo, Dashboard } from './types';

const started = Date.now();

export function demoDashboard(): Dashboard {
  const t = (Date.now() - started) / 1000;
  const cycle = t % 48;
  const wanUp = cycle < 12 || cycle >= 24;
  const pci = cycle < 33 ? 513 : 226;
  const sinr = 20 + Math.sin(t / 4) * 4;
  const wave = (amp: number, period: number, phase = 0) =>
    Math.max(0, amp * (0.6 + 0.4 * Math.sin((t / period) * Math.PI * 2 + phase)));

  return {
    wan_up: wanUp,
    device: { hostname: 'U60-Pro', uptime_secs: 86_400 * 3, kernel: '5.15.170', load_avg: [0.42, 0.38, 0.31] },
    battery: {
      percent: 88,
      charging: true,
      state: 'charging',
      current_ma: 534,
      charge_type: 'Fast',
      time_to_full_secs: 1800,
      temperature_c: 39,
      voltage_mv: 4021,
    },
    cpu: { usage: 23, cores: [0, 25, 20, 47] },
    memory: { total: 1_590_000, available: 754_000 },
    speed: {
      rx_bps: wanUp ? Math.round(wave(11_000_000, 37) + 1_500_000) : 0,
      tx_bps: wanUp ? Math.round(wave(2_200_000, 53, 1.2) + 300_000) : 0,
    },
    data_usage: {
      rx_bytes: 1.24 * 1024 ** 3,
      tx_bytes: 0.31 * 1024 ** 3,
      day: { rx_bytes: 19 * 1024 ** 2, tx_bytes: 4 * 1024 ** 2 },
      limit_bytes: 50 * 1024 ** 3,
      reset_day: 1,
    },
    signal: {
      rsrp: -78,
      rsrq: -11,
      sinr,
      band: 'n41',
      network_type: '5G SA',
      operator: '中国移动',
      pci,
      carriers: [{ radio: 'NR', role: '主载波', band: 'n41', channel: 504990, pci, rsrp: -78, rsrq: -11, sinr },
        { radio: 'NR', role: '辅载波', band: 'n79', channel: 723333, pci: 264, rsrp: -87, rsrq: -14, sinr: 14 }],
    },
    thermal: { cpu: 56.4, modem: 58.9, modem_supported: true, battery: 39, zones: { cpu_0: 53.5, cpu_1: 55.1, modem: 58.9, battery: 39 } },
    sources: {},
  };
}

export function demoClients(): ClientInfo[] {
  return [
    { hostname: 'Demo laptop', ip: '192.0.2.29', mac: '02:00:00:00:00:29', band: '5G', signal: -42 },
    { hostname: 'Demo phone', ip: '192.0.2.153', mac: '02:00:00:00:00:53', band: '5G', signal: -55 },
    { hostname: 'iPad', ip: '192.168.0.203', mac: '22:4d:b7:ab:fa:18', band: '5G', signal: -61 },
  ];
}

export function isDemo(): boolean {
  return sessionStorage.getItem('mifipanel.demo') === '1';
}

export function setDemo(on: boolean) {
  if (on) sessionStorage.setItem('mifipanel.demo', '1');
  else sessionStorage.removeItem('mifipanel.demo');
}
