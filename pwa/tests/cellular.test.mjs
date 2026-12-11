import assert from 'node:assert/strict';
import test from 'node:test';
import { canApply, cellularRequest, readbackOutcome, modeNames, parseCell, readCapabilities, readCellular } from '../src/cellular/cellular.ts';

const modes = Object.keys(modeNames);
const capabilities = readCapabilities({
  network_modes: modes.map((value) => ({ value })).concat({ value: 'future-firmware-mode' }),
  lte_bands: [71, 1],
  nr_sa_bands: [78, 41],
});
const actual = readCellular({
  net_select: 'WL_AND_5G', lte_band_lock: '0', nr5g_sa_band_lock: '', nr5g_nsa_band_lock: '',
  lock_lte_cell: '0,0', lock_nr_cell: '0,0,0',
});

test('only advertised modes and bands can be applied, and the NR gate uses device mode', () => {
  assert.deepEqual(capabilities.modes, modes);
  assert.throws(() => readCapabilities({ network_modes: [] }));
  const nr = { kind: 'bands', radio: 'NR', bands: [78, 41] };
  assert.equal(canApply(nr, capabilities, actual), false);
  assert.equal(canApply(nr, capabilities, { ...actual, preferredMode: 'Only_5G' }, 'NSA'), false);
  assert.equal(canApply(nr, capabilities, actual, 'SA'), false);
  assert.equal(canApply(nr, capabilities, { ...actual, preferredMode: 'Only_5G' }, '5G SA'), true);
  assert.equal(canApply({ ...nr, bands: [79] }, capabilities, { ...actual, preferredMode: 'Only_5G' }, 'SA'), false);
  const reduced = readCapabilities({ network_modes: [{ value: 'Only_LTE' }], lte_bands: [1], nr_sa_bands: [] });
  assert.equal(canApply({ kind: 'mode', mode: 'Only_5G' }, reduced, actual), false);
});

test('confirmed requests preserve the original n41 contract and exact multi-band masks', () => {
  assert.deepEqual(cellularRequest({ kind: 'bands', radio: 'NR', bands: [41] }), {
    path: '/cell/band/nr', method: 'POST', payload: { nr5g_type: 'SA', nr5g_band: '41' },
  });
  assert.equal(cellularRequest({ kind: 'bands', radio: 'NR', bands: [78, 41] }).payload.nr5g_band, '41,78');
  const lte = { kind: 'bands', radio: 'LTE', bands: [71, 1] };
  const mask = cellularRequest(lte).payload.lte_band_mask;
  assert.equal(mask, '1180591620717411303425');
  assert.equal(readbackOutcome(lte, readCellular({ lte_band_lock: mask })), 'matched');
});

test('LTE band readback decodes the hexadecimal mask returned by OpenUI', () => {
  const readback = readCellular({ lte_band_lock: '0x87e29a0e00df' });
  const bands = [1, 2, 3, 4, 5, 7, 8, 18, 19, 20, 26, 28, 29, 32, 34, 38, 39, 40, 41, 42, 43, 48];
  assert.equal(readbackOutcome({ kind: 'bands', radio: 'LTE', bands }, readback), 'matched');
  assert.deepEqual(readback.lteBands, bands);
  assert.equal(readbackOutcome({ kind: 'bands', radio: 'LTE', bands: [1] }, readback), 'different');
});

test('LTE band readback keeps all 128 bits and rejects invalid masks', () => {
  assert.deepEqual(readCellular({ lte_band_lock: ' 0X80000000000000000000000000000001 ' }).lteBands, [1, 128]);
  assert.deepEqual(readCellular({ lte_band_lock: '0x0' }).lteBands, []);
  assert.deepEqual(readCellular({ lte_band_lock: 1 }).lteBands, [1]);
  for (const mask of ['', '-1', '+1', '1.5', '0x', '0xg', '0b1', '0x100000000000000000000000000000000',
    '340282366920938463463374607431768211456', Number.MAX_SAFE_INTEGER + 1]) {
    assert.equal(readCellular({ lte_band_lock: mask }).lteBands, null, String(mask));
  }
});

test('cell requests distinguish signal values, missing readback and independent RAT unlocks', () => {
  assert.equal(parseCell('LTE', '-1', '3500'), null);
  assert.equal(parseCell('NR', '1008', '635000', '78'), null);
  assert.equal(parseCell('LTE', 0, 0), null);
  const cell = parseCell('NR', 0, '630912', 78);
  assert.deepEqual(cell, { radio: 'NR', pci: 0, channel: 630912, band: 78 });
  assert.deepEqual(cellularRequest({ kind: 'cell', cell }).payload, {
    lock_nr_pci: '0', lock_nr_earfcn: '630912', lock_nr_cell_band: '78',
  });
  assert.equal(readbackOutcome({ kind: 'cell', cell }, readCellular({ lock_nr_cell: '0,630912,78' })), 'matched');
  assert.equal(readbackOutcome({ kind: 'cell', cell }, readCellular({ nr5g_pci: 0, nr5g_action_channel: 630912 })), 'missing');
  assert.deepEqual(cellularRequest({ kind: 'clear-cell', radio: 'LTE' }), {
    path: '/cell/lock/lte', method: 'POST', payload: { lock_lte_pci: '0', lock_lte_earfcn: '0' },
  });
  assert.deepEqual(cellularRequest({ kind: 'clear-cell', radio: 'NR' }), {
    path: '/cell/lock/nr', method: 'POST', payload: { lock_nr_pci: '0', lock_nr_earfcn: '0', lock_nr_cell_band: '0' },
  });
  const clearBands = { kind: 'clear-bands' };
  assert.equal(cellularRequest(clearBands).path, '/cell/band/reset');
  assert.equal(readbackOutcome(clearBands, actual), 'matched');
  assert.equal(readbackOutcome(clearBands, readCellular({ lte_band_lock: '1' })), 'different');
  assert.equal(readbackOutcome(clearBands, readCellular({ lte_band_lock: '0', nr5g_sa_band_lock: '' })), 'missing');
  assert.equal(readbackOutcome({ kind: 'clear-cell', radio: 'LTE' }, readCellular({})), 'missing');
});
