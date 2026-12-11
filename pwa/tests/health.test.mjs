import assert from 'node:assert/strict';
import test from 'node:test';
import { registerHooks } from 'node:module';
import { formatBps, trafficTotal } from '../src/format.ts';
import { assessWarnings, reading, sourceLabel } from '../src/health.ts';
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    return nextResolve(specifier === './cellular/cellular' ? `${specifier}.ts` : specifier, context);
  },
});
const { normalizeDashboard } = await import('../src/normalize.ts');
hooks.deregister();

const timestamp = 1796947258225;
const fresh = { sampled_at_ms: timestamp, age_ms: 0, ttl_ms: 10_000, stale: false };
const fixture = {
  battery: { capacity: 0, status: 'Discharging', temperature: 450, voltage_uv: 4_112_500, current_ua: -412_500 },
  speed: { rx_speed: 1_000_000, tx_speed: 0 },
  signal: {
    network_type: 'SA', nr5g_action_band: 'n41', nr5g_action_channel: 504990, nr5g_pci: 0,
    nr5g_rsrp: -75, nr5g_rsrq: -11, nr5g_snr: '0', lte_rsrp: -113, lte_snr: 12,
    nr5g_cell_id: 'private-cell', network_provider: '310260', network_provider_fullname: 'T-Mobile',
  },
  wan: { up: false },
  data_usage: {
    day: { rx_bytes: 0, tx_bytes: 0, time_secs: 0 },
    month: { rx_bytes: 100, tx_bytes: 200, time_secs: 3 },
    cycle: { rx_bytes: 70, tx_bytes: 80 },
    total: { rx_bytes: 500, tx_bytes: 600 },
    limit_bytes: 1_000, reset_day: 1,
  },
  thermal: { cpuss_temp: 75 },
  thermal_all: { cpu_0: 80, modem: 0, modem_supported: true, usb: 0, source: fresh },
  cpu: { overall: 0, cores: [0, 25, null] },
  memory: { total_kb: 1000, available_kb: 0, used_kb: 1000, usage_pct: 100 },
  sources: { signal: fresh, thermal: fresh },
  charge_control_error: 'apply failed',
};

test('OpenUI units, SA radio selection, exact zero and traffic periods', () => {
  const data = normalizeDashboard(fixture, undefined, 'private');
  assert.equal(data.battery.percent, 0);
  assert.equal(data.battery.current_ma, -412.5);
  assert.equal(data.battery.voltage_mv, 4112.5);
  assert.equal(data.battery.temperature_c, 45);
  assert.equal(data.battery.state, 'discharging');
  assert.equal(data.speed.rx_bps, 1_000_000);
  assert.equal(formatBps(data.speed.rx_bps), '8.0 Mbps');
  assert.equal(formatBps(data.speed.tx_bps), '0 bps');
  assert.equal(data.signal.band, 'n41');
  assert.equal(data.signal.operator, 'T-Mobile');
  assert.equal(normalizeDashboard({ signal: { operator: 'Telstra' } }).signal.operator, 'Telstra');
  assert.equal(normalizeDashboard({ signal: { carrier_name_unrelated: 'x' } }).signal.operator, null);
  assert.equal(data.signal.rsrp, -75);
  assert.equal(data.signal.sinr, 0);
  assert.equal(data.signal.pci, 0);
  assert.equal(data.signal.carriers[0].channel, 504990);
  assert.equal(normalizeDashboard({ signal: { network_type: 'SA', lte_rsrp: -80 } }).signal.rsrp, null);
  assert.equal(data.wan_up, false);
  assert.equal(trafficTotal(data.data_usage.day), 0);
  assert.equal(data.data_usage.day.time_secs, 0);
  assert.equal(trafficTotal(data.data_usage.month), 300);
  assert.equal(trafficTotal(data.data_usage.cycle), 150);
  assert.equal(trafficTotal(data.data_usage.total), 1_100);
  assert.equal(data.cpu.usage, 0);
  assert.deepEqual(data.cpu.cores, [0, 25, null]);
  assert.equal(data.memory.available, 0);
  assert.equal(data.thermal.modem, 0);
  assert.equal(data.thermal.zones.usb, 0);
});

test('public allowlist removes session-only fields and missing CPU package stays missing', () => {
  const data = normalizeDashboard({ ...fixture, thermal: {} });
  assert.equal(data.access, 'public');
  assert.equal(data.signal.cell_id, null);
  assert.equal(data.data_usage.cycle, undefined);
  assert.equal(data.data_usage.limit_bytes, null);
  assert.equal(data.data_usage.reset_day, null);
  assert.equal(data.charge_control_error, undefined);
  assert.equal(data.cpu.cores, undefined);
  assert.equal(data.memory, undefined);
  assert.equal(data.thermal.cpu, null);
  assert.equal(data.thermal.zones.cpu_0, 80);
  assert.equal(data.thermal.modem, 0);
  assert.equal(normalizeDashboard({ thermal_all: { modem: 77, modem_supported: false } }).thermal.modem, null);
});

test('source time and TTL preserve stale and missing independently', () => {
  const data = normalizeDashboard({
    sources: { thermal: { ...fresh, age_ms: 10001 } },
    thermal_all: { source: fresh },
  });
  assert.deepEqual(data.sources.modem, fresh);
  assert.equal(data.sources.thermal.sampled_at_ms, timestamp);
  assert.match(sourceLabel(data.sources.thermal), /旧读数.*采集于.*10 秒/);
  assert.equal(reading('0°C', data.sources.thermal), '0°C · 旧读数');
  assert.equal(reading('—', data.sources.thermal), '缺测');
  assert.equal(data.speed.rx_bps, null);
  assert.equal(data.wan_up, null);
});

function assessment(id, battery, thermal, sources, failed = false) {
  const dashboard = normalizeDashboard({ battery, thermal, sources });
  return assessWarnings(dashboard, failed).find((alert) => alert.id === id);
}

test('OpenUI warning thresholds are inclusive and fresh data can resolve warnings', () => {
  for (const [capacity, expected] of [[16, 'normal'], [15, 'warning'], [6, 'warning'], [5, 'error'], [0, 'error']]) {
    const result = assessment('battery-low', { capacity, status: 'Discharging' });
    assert.equal(result.level ?? result.state, expected);
  }
  for (const [id, key, inputs] of [
    ['battery-hot', 'temperature_c', [[44.9, 'normal'], [45, 'warning'], [49.9, 'warning'], [50, 'error']]],
    ['cpu-hot', 'cpuss_temp', [[74.9, 'normal'], [75, 'warning'], [89.9, 'warning'], [90, 'error']]],
  ]) {
    for (const [value, expected] of inputs) {
      const result = assessment(id, { [key]: value }, { [key]: value });
      assert.equal(result.level ?? result.state, expected);
    }
  }
  for (const [status, expected] of [['Charging', 'normal'], ['Full', 'normal'], ['Not charging', 'active'], ['Unknown', 'unknown']]) {
    assert.equal(assessment('battery-low', { capacity: 5, status }).state, expected);
  }
  assert.equal(assessment('cpu-hot', {}, { cpuss_temp: 90 }, { thermal: { stale: true } }).state, 'unknown');
  assert.equal(assessment('cpu-hot', {}, { cpuss_temp: 90 }, {}, true).state, 'unknown');
  assert.equal(assessment('battery-hot', {}).state, 'unknown');
});

test('charge control requires a private reading and explicit absence to recover', () => {
  const state = (raw, access) => assessWarnings(normalizeDashboard(raw, undefined, access), false)
    .find((warning) => warning.id === 'charge-control');
  assert.equal(state(fixture, 'private').level, 'error');
  assert.equal(state(fixture, 'public').state, 'unknown');
  assert.equal(state({}, 'private').state, 'unknown');
  assert.equal(state({ charge_control_error: null }, 'private').state, 'normal');
});
