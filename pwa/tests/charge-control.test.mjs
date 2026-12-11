import assert from 'node:assert/strict';
import test from 'node:test';
import { canControlCharge, chargePauseText, confirmedBy, parseChargeControl, parseCharger, validChargeLimit } from '../src/charge/chargeControl.ts';

const halted = parseChargeControl({
  available: true, battery_available: true, charger_available: true, charging_stopped: true,
  battery_status: 'Not charging', capacity: 85, charge_limit_enabled: true, charge_limit: 85,
  hysteresis: 5, manual_override: false, last_error: null,
});

test('the supported charging limit is an integer from 50 through 100', () => {
  assert.equal(validChargeLimit(50), true);
  assert.equal(validChargeLimit(100), true);
  for (const value of [49, 101, 55.5, '80', NaN, null]) assert.equal(validChargeLimit(value), false);
  assert.throws(() => parseChargeControl({ ...halted, hysteresis: 0 }), /回读无效/);
});

test('physical plug, firmware mode and pause cause use independent readbacks', () => {
  const charger = parseCharger({ charger_connect: '1', direct_power_supply_mode: 'enable' });
  assert.deepEqual(charger, { plugged: true, stopped: true });
  assert.deepEqual(parseCharger({ charger_connect: 0, direct_power_supply_mode: 'disable' }), { plugged: false, stopped: false });
  assert.deepEqual(parseCharger({}), { plugged: null, stopped: null });
  assert.equal(canControlCharge(halted, charger), true);
  assert.equal(canControlCharge(halted, { ...charger, stopped: false }), false);
  assert.equal(canControlCharge({ ...halted, capacity: null }, charger), false);
  assert.equal(chargePauseText(halted), '达到上限，已暂停');
  assert.equal(chargePauseText({ ...halted, capacity: 81 }), '上限策略暂停 · 回差区间');
  assert.equal(chargePauseText({ ...halted, capacity: 80 }), '已停止 · 原因未知');
  assert.equal(chargePauseText({ ...halted, manual_override: true }), '手动停止');
  assert.equal(confirmedBy(halted, { charging_stopped: true }), false);
  assert.equal(confirmedBy({ ...halted, manual_override: true }, { charging_stopped: true }), true);
  assert.equal(confirmedBy({ ...halted, charging_stopped: false }, { charging_stopped: false }), true);
});
