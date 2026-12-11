import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';

const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('./') && context.parentURL?.includes('/src/diagnostics/')
      && !specifier.endsWith('.ts')) {
      return nextResolve(`${specifier}.ts`, context);
    }
    return nextResolve(specifier, context);
  },
});
const { freezeDiagnosticCsv } = await import('../src/diagnostics/diagnosticCsv.ts');
const { diagnosticFrame, diagnosticMetrics, diagnosticRange } = await import('../src/diagnostics/history.ts');
hooks.deregister();

const to = Date.parse('2026-12-11T00:05:00.357Z');
const range = diagnosticRange(to, 5);
const from = range.from;
const primary = { radio: 'NR', role: '主载波', band: 'n41', channel: 504990, pci: 226, rsrp: -75, rsrq: -11, sinr: 19 };
const secondary = { ...primary, role: '辅载波', band: 'n79', channel: 723333, pci: 0, rsrp: -100, rsrq: -20, sinr: 0 };
function reading(at, stale = false) {
  return diagnosticFrame({
    battery: { percent: 30, voltage_mv: 4000, current_ma: -750, state: 'discharging', temperature_c: 45 },
    sources: { signal: { sampled_at_ms: from - 1500, stale } },
    signal: { network_type: 'SA', carriers: [primary, { ...secondary }] },
    speed: { rx_bps: 0 },
    cpu: { usage: 80 },
    thermal: { modem_supported: false },
  }, at);
}

function readRows(csv) {
  assert.equal(csv[0], '\uFEFF');
  // Read escaped quotes and embedded line breaks as characters in the quoted field.
  const field = /"((?:""|[^"])*)"([,]|\r\n)/gy;
  field.lastIndex = 1;
  const rows = [];
  let row = [];
  while (field.lastIndex < csv.length) {
    const match = field.exec(csv);
    assert.ok(match, 'every record must consist of quoted CSV fields');
    row.push(match[1].replaceAll('""', '"'));
    if (match[2] === '\r\n') {
      rows.push(row);
      row = [];
    }
  }
  const [header, ...records] = rows;
  return records.map((record) => {
    assert.equal(record.length, header.length);
    return Object.fromEntries(header.map((column, index) => [column, record[index]]));
  });
}

test('CSV keeps all ten metrics, selected carrier and time source semantics', () => {
  process.env.TZ = 'Asia/Kathmandu';
  const frames = [reading(from - 1), reading(from), reading(from + 5000), reading(to, true), reading(to + 1)];
  const snapshot = freezeDiagnosticCsv({ range, minutes: 5, band: 'n79', history: { frames, events: [] } });
  const [window, ...samples] = readRows(snapshot.csv);
  assert.ok(['Asia/Kathmandu', 'Asia/Katmandu'].includes(window.time_zone));
  assert.equal(window.window_from, '2026-12-11T05:45:00.357+05:45');
  assert.equal(window.window_to, '2026-12-11T05:50:00.357+05:45');
  assert.equal(window.coverage_from, window.window_from);
  assert.equal(window.coverage_to, window.window_to);
  assert.equal(window.selected_band, 'n79');
  assert.equal(window.simulated, 'false');
  assert.deepEqual([...new Set(samples.map((row) => row.metric))], Object.keys(diagnosticMetrics));

  const sinr = samples.filter((row) => row.metric === 'sinr');
  assert.equal(sinr.length, 2);
  assert.equal(sinr[0].sample_time, '2026-12-11T05:44:58.857+05:45');
  assert.equal(sinr[0].receipt_time, window.window_from);
  assert.equal(sinr[0].observed_time, window.window_from);
  assert.equal(sinr[0].carrier, 'NR/SCC/n79/723333/0');
  assert.equal(sinr[0].carrier_radio, 'NR');
  assert.equal(sinr[0].carrier_role, '辅载波');
  assert.equal(sinr[0].carrier_band, 'n79');
  assert.equal(sinr[0].carrier_channel, '723333');
  assert.equal(sinr[0].carrier_pci, '0');
  assert.deepEqual(sinr.map(({ value, quality, reference_band }) => [value, quality, reference_band]),
    [['0', 'valid', 'fair'], ['0', 'stale', '']]);
  assert.equal(sinr[1].sample_time, sinr[0].sample_time);
  assert.equal(sinr[1].observed_time, window.window_to);
  assert.equal(sinr[1].source, 'radio');

  const sample = (metric) => samples.find((row) => row.metric === metric);
  assert.equal(sample('rsrq').reference_band, 'fair');
  assert.equal(sample('battery').reference_band, 'fair');
  assert.equal(sample('battery-power').value, '-3');
  assert.equal(sample('battery-power').battery_state, 'discharging');
  assert.equal(sample('battery-power').reference_band, 'poor');
  assert.equal(sample('battery-temp').reference_band, 'fair');
  assert.equal(sample('cpu').reference_band, 'poor');
  assert.equal(sample('wan-down').value, '0');
  assert.equal(sample('wan-down').reference_band, 'neutral');
  assert.equal(sample('wan-down').sample_time, '');
  assert.equal(sample('wan-down').carrier, '');
  assert.equal(sample('wan-down').carrier_pci, '');
  assert.equal(sample('wan-up').quality, 'missing');
  assert.equal(sample('wan-up').value, '');
  assert.equal(sample('modem-temp').quality, 'unsupported');
  assert.equal(sample('modem-temp').value, '');
});

test('CSV snapshot fixes cutoff, selected band and boundary events even when input changes', () => {
  process.env.TZ = 'America/St_Johns';
  const makeEvent = (observedAt, label, level) => ({ observedAt, label, level, id: String(observedAt) });
  const label = '  =HYPERLINK("https://bad.example","test")\r\n会话';
  const history = { frames: [reading(from + 5000)], events: [
    makeEvent(from - 1, '太早', 'info'), makeEvent(from, label, 'warning'),
    makeEvent(to, '窗口截止事件', 'recovery'), makeEvent(to + 1, '太晚', 'info'),
  ] };
  const selection = { range: { ...range }, minutes: 5, band: 'n79', history };
  const snapshot = freezeDiagnosticCsv(selection);
  selection.range.to += 5000;
  selection.band = 'n41';
  history.frames[0].radio.carriers[1].pci = 100;
  history.frames.push(reading(to + 5000));
  history.events[1].label = 'changed';
  const rows = readRows(snapshot.csv);
  assert.equal(snapshot.band, 'n79');
  assert.equal(snapshot.window.to, '2026-12-10T20:35:00.357-03:30');
  assert.deepEqual(snapshot.coverage, { from: '2026-12-10T20:30:05.357-03:30', to: '2026-12-10T20:30:05.357-03:30' });
  assert.deepEqual(rows.filter((row) => row.record_type === 'event').map((row) => [
    row.event_id, row.observed_time, row.event_label, row.event_level, row.sample_time, row.quality,
  ]), [
    [String(from), '2026-12-10T20:30:00.357-03:30', `'${label}`, 'warning', '', ''],
    [String(to), '2026-12-10T20:35:00.357-03:30', '窗口截止事件', 'recovery', '', ''],
  ]);
  assert.equal(rows.find((row) => row.metric === 'rsrp').carrier_pci, '0');
});

test('empty samples report no coverage and still keep an event and simulated origin', () => {
  process.env.TZ = 'UTC';
  const events = [{ id: 'boundary', observedAt: to, label: '设备采集中断', level: 'warning' }];
  const snapshot = freezeDiagnosticCsv({ range, minutes: 5, band: null, history: { events, frames: [] } }, true);
  const [window, event] = readRows(snapshot.csv);
  assert.equal(snapshot.coverage, null);
  assert.equal(window.coverage_from, '');
  assert.equal(window.coverage_to, '');
  assert.equal(window.window_to, '2026-12-11T00:05:00.357+00:00');
  assert.equal(window.simulated, 'true');
  assert.equal(event.event_id, 'boundary');
  assert.match(snapshot.fileName, /-simulated\.csv$/);
});
