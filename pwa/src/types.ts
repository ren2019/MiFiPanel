import type { CellularReadback } from './cellular/cellular';

export interface DeviceInfo {
  hostname?: string;
  uptime_secs?: number;
  kernel?: string;
  load_avg?: number[];
}

export type BatteryState = 'charging' | 'discharging' | 'full' | 'not_charging';

export interface BatteryInfo {
  state?: BatteryState | null;
  charge_type?: string | null;
  time_to_empty_secs?: number | null;
  time_to_full_secs?: number | null;
  percent?: number | null;
  charging?: boolean | null;
  temperature_c?: number | null;
  voltage_mv?: number | null;
  current_ma?: number | null;
}

/** OpenUI throughput in bytes per second, despite the historical field suffix. */
export interface SpeedInfo {
  rx_bps?: number | null;
  tx_bps?: number | null;
}

export interface TrafficPeriod {
  time_secs?: number | null;
  rx_bytes: number | null;
  tx_bytes: number | null;
}

export interface DataUsage {
  rx_bytes?: number | null;
  tx_bytes?: number | null;
  limit_bytes?: number | null;
  reset_day?: number | null;
  month?: TrafficPeriod;
  since_power_on?: TrafficPeriod;
  session?: TrafficPeriod;
  day?: TrafficPeriod;
  cycle?: TrafficPeriod;
  total?: TrafficPeriod;
}

export interface CarrierReading {
  radio: 'NR' | 'LTE';
  role: '主载波' | '辅载波';
  band: string;
  pci: number | null;
  channel: number | null;
  uplink?: boolean;
  rsrp: number | null;
  rsrq: number | null;
  sinr: number | null;
}

export interface SignalInfo {
  rsrp?: number | null;
  rsrq?: number | null;
  sinr?: number | null;
  band?: string | null;
  network_type?: string | null;
  operator?: string | null;
  pci?: number | null;
  cell_id?: string | null;
  carriers?: CarrierReading[];
  qci?: number | null;
  cellular?: CellularReadback;
}

export interface ThermalInfo {
  modem_supported?: boolean | null;
  zones?: Record<string, number>;
  cpu?: number | null;
  modem?: number | null;
  battery?: number | null;
}

export interface ClientInfo {
  hostname?: string;
  ip?: string;
  mac?: string;
  band?: string | null;
  signal?: number | null;
}

export type TelemetryAccess = 'public' | 'private';

export interface SourceFreshness {
  sampled_at_ms: number | null;
  age_ms: number | null;
  ttl_ms: number | null;
  stale: boolean;
  error?: string;
}

export interface Dashboard {
  access?: TelemetryAccess;
  wan_up?: boolean | null;
  charge_control_error?: string | null;
  device?: DeviceInfo;
  battery?: BatteryInfo;
  cpu?: { usage?: number | null; cores?: (number | null)[] };
  memory?: { total?: number | null; available?: number | null; used?: number | null; usage?: number | null };
  speed?: SpeedInfo;
  data_usage?: DataUsage | null;
  signal?: SignalInfo | null;
  thermal?: ThermalInfo | null;
  sources?: Record<string, SourceFreshness>;
  [key: string]: unknown;
}

export type ConnectionState = 'disconnected' | 'connecting' | 'online' | 'error';
