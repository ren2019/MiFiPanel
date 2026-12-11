import { readCellular } from './cellular/cellular';
import type { BatteryInfo, BatteryState, CarrierReading, ClientInfo, Dashboard, SignalInfo, SourceFreshness, TelemetryAccess, ThermalInfo, TrafficPeriod } from './types';

type Json = Record<string, unknown>;

function isRecord(v: unknown): v is Json {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function num(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const match = value.trim().match(/^([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)(?:\s*(?:dBm|dB|%|°C))?$/i);
    if (!match) return null;
    const n = Number(match[1]);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/** Breadth-first search for the first key matching a pattern. */
function findKey(root: unknown, patterns: RegExp[], depth = 0): unknown {
  if (depth > 6 || root == null) return undefined;
  if (Array.isArray(root)) {
    for (const item of root) {
      const hit = findKey(item, patterns, depth + 1);
      if (hit !== undefined) return hit;
    }
    return undefined;
  }
  if (!isRecord(root)) return undefined;
  for (const [key, value] of Object.entries(root)) {
    if (patterns.some((p) => p.test(key))) return value;
  }
  for (const value of Object.values(root)) {
    if (isRecord(value) || Array.isArray(value)) {
      const hit = findKey(value, patterns, depth + 1);
      if (hit !== undefined) return hit;
    }
  }
  return undefined;
}

function firstNum(root: unknown, patterns: RegExp[]): number | null {
  return num(findKey(root, patterns));
}

function firstText(root: unknown, patterns: RegExp[]): string | null {
  const v = findKey(root, patterns);
  if (typeof v === 'string' && v.trim()) return v.trim();
  if (typeof v === 'number') return String(v);
  return null;
}

function scale(value: unknown, divisor: number): number | null {
  const reading = num(value);
  return reading == null ? null : reading / divisor;
}

function between(value: unknown, min: number, max = Infinity): number | null {
  const reading = num(value);
  return reading != null && reading >= min && reading <= max ? reading : null;
}

export function normalizeBattery(raw: unknown): BatteryInfo {
  const battery = isRecord(raw) ? raw : {};
  const flag = battery.charging;
  const status = typeof battery.status === 'string' ? battery.status.trim().toLowerCase() : '';
  const state: BatteryState | null = status === 'charging' || status === 'discharging' || status === 'full'
    ? status : status === 'not charging' ? 'not_charging' : flag === true ? 'charging' : null;
  return {
    percent: between(battery.capacity ?? battery.percent, 0, 100),
    state,
    charging: state ? state === 'charging' || state === 'full' : typeof flag === 'boolean' ? flag : null,
    temperature_c: between(num(battery.temperature_c) ?? scale(battery.temperature, 10), -40, 150),
    voltage_mv: between(num(battery.voltage_mv) ?? scale(battery.voltage_uv, 1000), 0),
    current_ma: num(battery.current_ma) ?? scale(battery.current_ua, 1000),
    charge_type: firstText(battery, [/^charge_type$/]),
    time_to_empty_secs: between(battery.time_to_empty_secs, 0),
    time_to_full_secs: between(battery.time_to_full_secs, 0),
  };
}

export function normalizeSignal(raw: unknown): SignalInfo {
  const signal = isRecord(raw) ? raw : {};
  const networkType = firstText(raw, [/network_type/i, /net_type/i, /^mode$/i, /rat/i]);
  const standalone = /^(?:5g\s*)?sa$/i.test(networkType ?? '');
  const radio = standalone ? 'nr5g' : 'lte';
  const hasRadioFields = Object.keys(signal).some((key) => /^(nr5g|lte)_(rsrp|rsrq|snr)$/.test(key));
  return {
    rsrp: num(signal.rsrp) ?? (hasRadioFields ? num(signal[`${radio}_rsrp`]) : firstNum(raw, [/rsrp/i])),
    rsrq: num(signal.rsrq) ?? (hasRadioFields ? num(signal[`${radio}_rsrq`]) : firstNum(raw, [/rsrq/i])),
    sinr: num(signal.sinr) ?? (hasRadioFields ? num(signal[`${radio}_snr`]) : firstNum(raw, [/sinr/i, /snr/i])),
    band: standalone && signal.nr5g_action_band != null
      ? firstText(signal, [/^nr5g_action_band$/i])?.replace(/^n?(?=\d)/i, 'n') ?? null
      : firstText(signal, standalone ? [/^band$/i] : [/^(?:band|wan_active_band|lte_band)$/i]),
    network_type: networkType,
    operator: firstText(signal, [/^network_provider_fullname$/i])
      ?? firstText(signal, [/^(?:operator|provider|carrier)$/i])
      ?? firstText(signal, [/^(?:network_provider|plmn)$/i]),
    pci: num(signal[`${radio}_pci`]) ?? firstNum(raw, [/^pci$/i]),
    cell_id: firstText(signal, standalone ? [/^(?:nr5g_cell_id|cell_id)$/i] : [/^(?:lte_cell_id|cell_id)$/i]),
    qci: firstNum(raw, [/^(?:wan_)?qci$/i]),
    carriers: readCarriers(signal),
  };
}

function uplinkFlag(value: string | undefined): boolean | undefined {
  const flag = value?.trim();
  return flag === '1' ? true : flag === '0' ? false : undefined;
}

function readCarriers(signal: Json): CarrierReading[] {
  const carriers: CarrierReading[] = [];
  const nrBand = firstText(signal, [/^nr5g_action_band$/i]);
  if (nrBand && /^n?[1-9]\d*$/i.test(nrBand)) {
    carriers.push({
      radio: 'NR', role: '主载波', band: `n${nrBand.replace(/^n/i, '')}`,
      pci: num(signal.nr5g_pci), channel: num(signal.nr5g_action_channel),
      rsrp: num(signal.nr5g_rsrp), rsrq: num(signal.nr5g_rsrq), sinr: num(signal.nr5g_snr),
    });
    if (typeof signal.nrca === 'string') {
      for (const entry of signal.nrca.split(';')) {
        const [rawUplink, rawPci, , rawBand, rawChannel, , , rsrp, rsrq, sinr] = entry.split(',');
        const band = num(rawBand);
        const channel = num(rawChannel);
        const pci = num(rawPci);
        if (!band || !channel || (channel === carriers[0].channel && pci === carriers[0].pci)) continue;
        carriers.push({ radio: 'NR', role: '辅载波', band: `n${band}`, channel, pci, uplink: uplinkFlag(rawUplink), rsrp: num(rsrp), rsrq: num(rsrq), sinr: num(sinr) });
      }
    }
  }
  const lteBand = firstText(signal, [/^lte_band$/i, /^wan_active_band$/i]);
  if (lteBand && /^B[1-9]\d*$/i.test(lteBand)) {
    carriers.push({
      radio: 'LTE', role: '主载波', band: lteBand.toUpperCase(),
      pci: num(signal.lte_pci), channel: num(signal.wan_active_channel),
      rsrp: num(signal.lte_rsrp), rsrq: num(signal.lte_rsrq), sinr: num(signal.lte_snr),
    });
    if (typeof signal.lteca === 'string') {
      const signals = typeof signal.ltecasig === 'string' ? signal.ltecasig.split(';') : [];
      let secondary = 0;
      for (const entry of signal.lteca.split(';')) {
        const [rawPci, rawBand, , rawChannel, width] = entry.split(',');
        if (width === undefined) continue;
        const band = num(rawBand);
        const channel = num(rawChannel);
        const pci = num(rawPci);
        if (channel === num(signal.wan_active_channel) && pci === num(signal.lte_pci)) continue;
        const [rsrp, rsrq, sinr, , uplink] = signals[secondary++]?.split(',') ?? [];
        if (!band || channel == null || pci == null) continue;
        carriers.push({ radio: 'LTE', role: '辅载波', band: `B${band}`, channel, pci,
          uplink: uplinkFlag(uplink), rsrp: num(rsrp), rsrq: num(rsrq), sinr: num(sinr) });
      }
    }

  }
  return carriers;
}

const thermalZones = [
  'cpu_0', 'cpu_1', 'cpu_2', 'cpu_3', 'modem', 'modem_ss0', 'modem_ss1', 'modem_ss2',
  'battery', 'usb', 'eth_phy', 'pmic', 'xo_therm', 'pa', 'sdr',
];

export function normalizeThermal(raw: unknown, details?: unknown): ThermalInfo {
  const thermal = isRecord(raw) ? raw : {};
  const probes = isRecord(details) ? details : {};
  const modemSupported = typeof probes.modem_supported === 'boolean' ? probes.modem_supported : null;
  const zones: Record<string, number> = {};
  for (const name of thermalZones) {
    if (name === 'modem' && modemSupported === false) continue;
    const reading = between(probes[name], -40, 150);
    if (reading != null) zones[name] = reading;
  }
  return {
    cpu: between(thermal.cpuss_temp ?? thermal.cpu_temp_c ?? thermal.cpu_temp ?? thermal.cpu, -40, 150),
    modem: modemSupported === false ? null : zones.modem ?? between(thermal.modem, -40, 150),
    modem_supported: modemSupported,
    battery: zones.battery ?? between(thermal.battery, -40, 150),
    zones,
  };
}

export function normalizeFreshness(value: unknown): SourceFreshness | undefined {
  if (!isRecord(value)) return undefined;
  const age = between(value.age_ms, 0);
  const ttl = between(value.ttl_ms, 0);
  return {
    sampled_at_ms: between(value.sampled_at_ms, 0, 8.64e15),
    age_ms: age,
    ttl_ms: ttl,
    stale: value.stale === true || (age != null && ttl != null && age > ttl),
    ...(typeof value.error === 'string' ? { error: value.error } : {}),
  };
}

export function normalizeClients(raw: unknown): ClientInfo[] {
  const list = Array.isArray(raw)
    ? raw
    : isRecord(raw) && Array.isArray(raw.clients)
      ? raw.clients
      : isRecord(raw) && Array.isArray(raw.data)
        ? raw.data
        : [];
  return list.slice(0, 32).map((c) => {
    const item = isRecord(c) ? c : {};
    return {
      hostname: firstText(item, [/hostname/i, /name/i]) ?? undefined,
      ip: firstText(item, [/ip/i, /addr/i]) || '',
      mac: firstText(item, [/mac/i]) || '',
      band: firstText(item, [/band/i, /freq/i]),
      signal: firstNum(item, [/rssi/i, /signal/i]),
    };
  });
}

export function normalizeDashboard(raw: unknown, thermal?: unknown, access: TelemetryAccess = 'public'): Dashboard {
  const root = isRecord(raw) ? raw : {};
  const isPrivate = access === 'private';
  const rawBattery = isRecord(root.battery) ? root.battery : {};
  const battery = normalizeBattery(isPrivate ? rawBattery : {
    capacity: rawBattery.capacity, percent: rawBattery.percent, status: rawBattery.status,
    charging: rawBattery.charging, temperature: rawBattery.temperature, temperature_c: rawBattery.temperature_c,
    voltage_uv: rawBattery.voltage_uv, voltage_mv: rawBattery.voltage_mv,
    current_ua: rawBattery.current_ua, current_ma: rawBattery.current_ma,
  });
  const speed = isRecord(root.speed) ? root.speed : {};
  const usage = isRecord(root.data_usage) ? root.data_usage : {};
  const month = readPeriod(usage.month ?? usage);
  const cpu = isRecord(root.cpu) ? root.cpu : {};
  const memory = isRecord(root.memory) ? root.memory : {};
  const device = isRecord(root.device) ? root.device : {};
  const wan = isRecord(root.wan) ? root.wan : {};
  const probes = isRecord(thermal) && isPrivate ? thermal : isRecord(root.thermal_all) ? root.thermal_all : {};
  const rawSources = isRecord(root.sources) ? root.sources : {};
  const sources: Record<string, SourceFreshness> = {};
  for (const name of ['battery', 'cpu', 'memory', 'speed', 'signal', 'thermal', 'data_usage', 'wan']) {
    const reading = normalizeFreshness(rawSources[name]);
    if (reading) sources[name] = reading;
  }
  const modemSource = normalizeFreshness(probes.source);
  if (modemSource) sources.modem = modemSource;
  const signal = normalizeSignal(root.signal);
  if (isPrivate && isRecord(root.signal)) signal.cellular = readCellular(root.signal);
  if (!isPrivate) {
    signal.cell_id = null;
    signal.qci = null;
  }
  return {
    access,
    device: isPrivate ? {
      hostname: firstText(device, [/^hostname$/]) ?? undefined,
      kernel: firstText(device, [/^kernel$/]) ?? undefined,
      uptime_secs: between(device.uptime_secs, 0) ?? undefined,
      load_avg: Array.isArray(device.load_avg) ? device.load_avg.map(num).filter((v) => v != null) : undefined,
    } : undefined,
    battery,
    cpu: {
      usage: between(cpu.overall ?? cpu.usage, 0, 100),
      cores: isPrivate && Array.isArray(cpu.cores) ? cpu.cores.map((v) => between(v, 0, 100)) : undefined,
    },
    memory: isPrivate ? {
      total: between(memory.total_kb ?? memory.total, 0),
      available: between(memory.available_kb ?? memory.available, 0),
      used: between(memory.used_kb, 0),
      usage: between(memory.usage_pct, 0, 100),
    } : undefined,
    speed: {
      rx_bps: between(speed.rx_speed ?? speed.rx_bps, 0),
      tx_bps: between(speed.tx_speed ?? speed.tx_bps, 0),
    },
    data_usage: {
      rx_bytes: month?.rx_bytes ?? null,
      tx_bytes: month?.tx_bytes ?? null,
      month,
      limit_bytes: isPrivate ? between(usage.limit_bytes, 0) : null,
      reset_day: isPrivate ? between(usage.reset_day, 1, 31) : null,
      day: readPeriod(usage.day),
      cycle: isPrivate ? readPeriod(usage.cycle) : undefined,
      total: readPeriod(usage.total),
      since_power_on: isPrivate ? readPeriod(usage.since_power_on) : undefined,
      session: isPrivate ? readPeriod(usage.session) : undefined,
    },
    signal,
    thermal: normalizeThermal(root.thermal, probes),
    sources,
    wan_up: typeof wan.up === 'boolean' ? wan.up : typeof root.wan_up === 'boolean' ? root.wan_up : null,
    charge_control_error: isPrivate && 'charge_control_error' in root ? firstText(root, [/^charge_control_error$/]) : undefined,
  };
}

function readPeriod(value: unknown): TrafficPeriod | undefined {
  return isRecord(value) ? {
    rx_bytes: between(value.rx_bytes, 0),
    tx_bytes: between(value.tx_bytes, 0),
    time_secs: between(value.time_secs, 0),
  } : undefined;
}
