import assert from 'node:assert/strict';
import test from 'node:test';
import {
  carrierKey, diagnosticFrame, diagnosticRange, diagnosticSample, diagnosticSeries,
  emptyDiagnosticHistory, recordDiagnosticFrame,
} from '../src/diagnostics/history.ts';

const time = new Date(2026, 11, 10, 23, 59, 37).getTime();
const primary = { radio: 'NR', role: '主载波', band: 'n41', channel: 504990, pci: 226, rsrp: -75, rsrq: -11, sinr: 0 };
const secondary = { ...primary, role: '辅载波', band: 'n79', channel: 723333, pci: 264 };

function reading(overrides = {}) {
  return {
    battery: { percent: 53, voltage_mv: 4258, current_ma: -400, state: 'discharging', temperature_c: 25 },
    speed: { rx_bps: 1_000_000, tx_bps: 0 }, cpu: { usage: 10.3 }, wan_up: true,
    thermal: { modem: 35.1, modem_supported: true },
    signal: { network_type: 'SA', carriers: [primary, secondary] },
    sources: { signal: { sampled_at_ms: time - 500 }, modem: { sampled_at_ms: time - 10 } },
    ...overrides,
  };
}

function append(history, data, at) {
  return recordDiagnosticFrame(history, diagnosticFrame(data, at));
}

test('WAN is device-wide, preserves valid zero and converts bytes/s once', () => {
  const frame = diagnosticFrame(reading(), time);
  assert.equal(diagnosticSample(frame, 'wan-down', 'n79').value, 8);
  assert.equal(diagnosticSample(frame, 'wan-up').value, 0);
  assert.equal(diagnosticSample(frame, 'wan-up').quality, 'valid');
  assert.equal(diagnosticSample(frame, 'wan-down').carrier, null);
  assert.equal(diagnosticSample(frame, 'wan-down').sampledAt, null);
  assert.equal(diagnosticSample(frame, 'wan-down').observedAt, time);
  assert.equal(diagnosticSample(frame, 'wan-down').receivedAt, time);
  assert.equal(diagnosticSample(frame, 'battery-power').value, -1.7032);
  assert.equal(diagnosticSample(diagnosticFrame(reading({ speed: { tx_bps: -1 } }), time), 'wan-up').quality, 'missing');
});

test('cached samples retain their source times, deduplicate by quality and recover', () => {
  const cached = { sampled_at_ms: time - 500 };
  const good = diagnosticFrame(reading(), time);
  const duplicate = diagnosticFrame(reading(), time + 5000);
  const stale = diagnosticFrame(reading({ sources: { signal: { ...cached, stale: true }, modem: { sampled_at_ms: time + 5030 } } }), time + 11_000);
  const staleAgain = diagnosticFrame(reading({ sources: { signal: { ...cached, stale: true } } }), time + 17_000);
  const recovered = diagnosticFrame(reading({ sources: { signal: { sampled_at_ms: time + 21_000 } } }), time + 22_000);
  const series = diagnosticSeries([good, duplicate, stale, staleAgain, recovered], 'sinr');
  assert.deepEqual(series.map((sample) => sample.quality), ['valid', 'stale', 'valid']);
  assert.equal(series[1].value, 0);
  assert.equal(series[1].sampledAt, time - 500);
  assert.equal(series[1].receivedAt, time + 11_000);
  assert.equal(diagnosticSample(stale, 'modem-temp').sampledAt, time + 5030);
  const history = [good, duplicate, stale, staleAgain, recovered].reduce(recordDiagnosticFrame, emptyDiagnosticHistory);
  assert.deepEqual(history.events.map((event) => event.level), ['warning', 'recovery']);
});

test('radio preserves primary/supplementary identities and supports LTE-only and disappearing carriers', () => {
  const first = diagnosticFrame(reading(), time);
  const movedPrimary = diagnosticFrame(reading({
    signal: { network_type: 'SA', carriers: [{ ...primary, pci: 227 }, secondary] },
    sources: { signal: { sampled_at_ms: time + 500 } },
  }), time + 1000);
  assert.equal(carrierKey(diagnosticSample(first, 'rsrp').carrier), 'NR/PCC/n41/504990/226');
  assert.equal(carrierKey(diagnosticSample(movedPrimary, 'rsrp').carrier), 'NR/PCC/n41/504990/227');
  assert.equal(carrierKey(diagnosticSample(first, 'rsrp', 'n79').carrier), 'NR/SCC/n79/723333/264');
  const changedRoles = diagnosticFrame(reading({
    signal: { network_type: 'SA', carriers: [{ ...primary, role: '辅载波' }, { ...secondary, role: '主载波' }] },
  }), time + 2000);
  assert.equal(carrierKey(diagnosticSample(changedRoles, 'rsrp').carrier), 'NR/PCC/n79/723333/264');
  const lte = diagnosticFrame(reading({ signal: { network_type: 'LTE', carriers: [] } }), time + 3000);
  assert.equal(diagnosticSample(lte, 'rsrp', 'n79').quality, 'unsupported');
  assert.equal(diagnosticSample(lte, 'wan-down').value, 8);
  const history = [first, movedPrimary].reduce(recordDiagnosticFrame, emptyDiagnosticHistory);
  assert.equal(history.events[0].label, '小区或载波变化');
});

test('late source snapshots never rewind a carrier or a temperature, and unrelated WAN values keep advancing', () => {
  const make = ({ sampled, pci, modem, rx }) => reading({
    speed: { rx_bps: rx, tx_bps: 0 },
    signal: { network_type: 'SA', carriers: [{ ...primary, pci }] },
    thermal: { modem, modem_supported: true },
    sources: { signal: { sampled_at_ms: sampled, age_ms: 10 }, modem: { sampled_at_ms: sampled, age_ms: 10 } },
  });
  let history = append(emptyDiagnosticHistory, make({ sampled: time - 10, pci: 226, modem: 35, rx: 0 }), time);
  history = append(history, make({ sampled: time + 2000, pci: 227, modem: 38, rx: 125_000 }), time + 5000);
  history = append(history, make({ sampled: time - 10, pci: 226, modem: 35, rx: 250_000 }), time + 10_000);
  history = append(history, make({ sampled: time + 2000, pci: 227, modem: 38, rx: 375_000 }), time + 15_000);
  const radio = diagnosticSeries(history.frames, 'rsrp');
  assert.deepEqual(radio.map((sample) => sample.carrier.pci), [226, 227, 227]);
  assert.deepEqual(radio.map((sample) => sample.quality), ['valid', 'valid', 'stale']);
  assert.equal(radio.at(-1).sampledAt, time + 2000);
  assert.equal(diagnosticSample(history.frames.at(-1), 'modem-temp').value, 38);
  assert.equal(diagnosticSample(history.frames.at(-1), 'wan-down').value, 3);
  assert.equal(history.events.filter((event) => event.label.includes('载波变化')).length, 1);
  assert.equal(history.events.filter((event) => event.label.includes('无线采集恢复')).length, 0);
});

test('window keeps the exact hour boundary and events roll across midnight independently of WAN state', () => {
  let history = append(emptyDiagnosticHistory, reading(), time);
  history = append(history, reading({ wan_up: false }), time + 7000);
  assert.equal(history.events[0].label, '移动网络掉线');
  const late = append(history, reading(), time + 5000);
  assert.equal(late, history);
  history = append(history, reading({ wan_up: false }), time + 3_600_000);
  assert.deepEqual(history.frames.map((frame) => frame.observedAt), [time, time + 7000, time + 3_600_000]);
  assert.deepEqual(diagnosticRange(time + 3_600_000, 60), { from: time, to: time + 3_600_000 });
  assert.equal(history.events.length, 0);
  assert.equal(history.frames.at(-1).wan, false);
});

test('a failed observation breaks the series once and recovery does not invent a radio change during the gap', () => {
  let history = append(emptyDiagnosticHistory, reading(), time);
  history = append(history, null, time + 1000);
  history = append(history, null, time + 2500);
  history = append(history, reading({ signal: { network_type: 'LTE' }, thermal: { modem_supported: false } }), time + 3000);
  assert.deepEqual(history.events.map((event) => event.label), ['设备采集中断', '设备采集恢复']);
  assert.equal(diagnosticSample(history.frames[1], 'cpu').quality, 'missing');
  assert.equal(diagnosticSample(history.frames[1], 'cpu').receivedAt, null);
  assert.equal(diagnosticSample(history.frames.at(-1), 'modem-temp').quality, 'unsupported');
});
