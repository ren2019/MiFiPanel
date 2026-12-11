import { isRecord } from './cellular/cellular';
import { LocalizedError } from './locale';
import { normalizeClients, normalizeDashboard, num } from './normalize';

const record = (value: unknown): Record<string, unknown> => isRecord(value) ? value : {};
const records = (value: unknown) => Array.isArray(value) ? value.filter(isRecord) : [];

export function readTopFlow(value: unknown) {
  const root = record(value);
  const device = record(root.device);
  const system = record(root.system);
  if (device.api_template !== 'MU5252' || device.api_template_supported !== 1
      || typeof system.hostname !== 'string' || !system.hostname.trim()) {
    throw new LocalizedError('此地址未返回受支持的 TopFlow（MU5252）状态。', 'This address did not return supported TopFlow (MU5252) status.');
  }

  const modem = records(root.modems).find((entry) => entry.role === 'integrated_5g');
  const radio = record(modem?.net);
  const wanStatus = record(modem?.wwan).status;
  const networkType = radio.type === 'ENDC' || radio.type === 'NSA' ? '5G NSA'
    : radio.type === 'NR5G' || radio.type === 'SA' ? '5G SA' : radio.type;
  const rawBand = typeof radio.band === 'string' ? radio.band : '';
  const lteBand = /^(?:LTE BAND |B)(\d+)$/i.exec(rawBand)?.[1];
  // datad derives both X75 radio blocks from the same vendor snapshot, but only the top-level block includes every band field.
  const summary = record(root.net);
  const nrChannel = num(radio.nr_channel);
  const nrPci = num(radio.nr_pci);
  const sameNrCell = nrChannel != null && nrChannel > 0 && nrPci != null
    && nrChannel === num(summary.nr_channel) && nrPci === num(summary.nr_pci);
  const nrBand = radio.nr_band ?? (sameNrCell ? summary.nr_band : undefined)
    ?? (networkType === '5G SA' ? /(?:^|\s)(n\d+)$/i.exec(rawBand)?.[1] : undefined);
  const ltePci = num(radio.lte_pci);
  const lteCell = num(radio.cell_id);
  const sameLteCell = ltePci != null && lteCell != null && lteCell > 0
    && ltePci === num(summary.lte_pci) && lteCell === num(summary.lte_cell_id);
  const traffic = record(modem?.traffic);
  const battery = record(root.battery);
  const charging = battery.charging === 1 ? 'charging' : battery.charging === 2 ? 'discharging' : undefined;
  const thermal = record(root.thermal);
  const zones = Object.fromEntries(records(thermal.zones).flatMap((zone) => {
    const celsius = num(zone.celsius);
    return typeof zone.name === 'string' && celsius != null && celsius >= -40 && celsius <= 150
      ? [[zone.name, celsius]] : [];
  }));
  const kibibytes = (bytes: unknown) => {
    const value = num(bytes);
    return value == null ? null : value / 1024;
  };

  const dashboard = normalizeDashboard({
    device: { hostname: system.hostname, uptime_secs: system.uptime },
    battery: battery.online === 0 ? undefined : {
      percent: battery.percent, status: charging, temperature_c: battery.temp,
      voltage_uv: battery.bat_uv, current_ua: battery.bat_ua,
    },
    thermal: { cpu_temp_c: thermal.cpu_celsius ?? system.cpu_temp },
    cpu: { usage: system.cpu_usage },
    memory: { total_kb: kibibytes(system.mem_total), available_kb: kibibytes(system.mem_avail), usage_pct: system.mem_used_pct },
    speed: { rx_speed: traffic.rx_speed, tx_speed: traffic.tx_speed },
    data_usage: { session: { rx_bytes: traffic.rx_bytes, tx_bytes: traffic.tx_bytes, time_secs: traffic.session_time } },
    signal: {
      network_type: networkType, operator: radio.operator,
      band: radio.band, lte_band: lteBand, wan_active_channel: radio.lte_channel ?? (sameLteCell ? summary.lte_channel : undefined),
      lte_pci: radio.lte_pci, lte_rsrp: radio.lte_rsrp, lte_rsrq: radio.lte_rsrq, lte_snr: radio.lte_snr,
      nr5g_action_band: nrBand, nr5g_action_channel: radio.nr_channel,
      nr5g_pci: radio.nr_pci, nr5g_rsrp: radio.nr_rsrp, nr5g_rsrq: radio.nr_rsrq, nr5g_snr: radio.nr_snr,
    },
    wan_up: wanStatus === 'disconnected' ? false
      : wanStatus === 'ipv4_connected' || wanStatus === 'ipv6_connected' || wanStatus === 'ipv4_ipv6_connected' ? true : null,
  }, undefined, 'private');
  return {
    dashboard: { ...dashboard, thermal: { ...dashboard.thermal, zones } },
    clients: normalizeClients(record(root.clients).list),
  };
}
