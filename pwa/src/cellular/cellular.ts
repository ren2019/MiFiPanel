export const modeNames = {
  WL_AND_5G: '5G / 4G / 3G',
  LTE_AND_5G: '5G NSA',
  Only_5G: '5G SA',
  WCDMA_AND_LTE: '4G / 3G',
  Only_LTE: '仅 4G',
  Only_WCDMA: '仅 3G',
};

type Mode = keyof typeof modeNames;
export type Radio = 'LTE' | 'NR';

export interface CellularCapabilities {
  modes: Mode[];
  lteBands: number[];
  nrSaBands: number[];
}

type Cell = { radio: 'LTE'; pci: number; channel: number }
  | { radio: 'NR'; pci: number; channel: number; band: number };

export type CellularAction =
  | { kind: 'mode'; mode: Mode }
  | { kind: 'bands'; radio: Radio; bands: number[] }
  | { kind: 'cell'; cell: Cell }
  | { kind: 'clear-cell'; radio: Radio }
  | { kind: 'clear-bands' };

export interface CellularReadback {
  preferredMode: Mode | null;
  lteBands: number[] | null;
  nrSaBands: number[] | null;
  nrNsaBands: number[] | null;
  lteCell: Cell | null | undefined;
  nrCell: Cell | null | undefined;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isMode(value: unknown): value is Mode {
  return typeof value === 'string' && Object.hasOwn(modeNames, value);
}

function integer(value: unknown, min: number, max: number) {
  const parsed = typeof value === 'string' && /^\d+$/.test(value.trim()) ? Number(value) : value;
  return typeof parsed === 'number' && Number.isInteger(parsed) && parsed >= min && parsed <= max ? parsed : null;
}

function bandNumbers(value: unknown, max: number): number[] | null {
  if (!Array.isArray(value)) return null;
  const bands = value.map((band) => integer(band, 1, max));
  if (bands.some((band) => band === null)) return null;
  return [...new Set(bands.filter((band) => band !== null))].sort((a, b) => a - b);
}

export class CellularCapabilitiesError extends Error {
  readonly reason: 'missing' | 'incomplete';

  constructor(reason: 'missing' | 'incomplete') {
    super(reason === 'missing' ? '设备未返回蜂窝网络能力' : '设备返回的蜂窝网络能力不完整');
    this.reason = reason;
  }
}

export function readCapabilities(value: unknown): CellularCapabilities {
  if (!isRecord(value) || !Array.isArray(value.network_modes)) throw new CellularCapabilitiesError('missing');
  const lteBands = bandNumbers(value.lte_bands, 128);
  const nrSaBands = bandNumbers(value.nr_sa_bands, 255);
  if (!lteBands || !nrSaBands) throw new CellularCapabilitiesError('incomplete');
  return {
    modes: [...new Set(value.network_modes.map((entry: unknown) => isRecord(entry) ? entry.value : null).filter(isMode))],
    lteBands,
    nrSaBands,
  };
}

export function parseCell(radio: Radio, rawPci: unknown, rawChannel: unknown, rawBand?: unknown): Cell | null {
  const pci = integer(rawPci, 0, radio === 'NR' ? 1007 : 503);
  const channel = integer(rawChannel, 0, radio === 'NR' ? 3279165 : 262143);
  if (pci == null || channel == null) return null;
  if (radio === 'LTE') return pci === 0 && channel === 0 ? null : { radio, pci, channel };
  const band = integer(rawBand, 1, 255);
  return band == null ? null : { radio, pci, channel, band };
}

function lteBandMask(raw: unknown): number[] | null {
  // A JSON number outside the safe integer range has already lost mask bits.
  const text = typeof raw === 'number' && Number.isSafeInteger(raw) ? String(raw) : raw;
  if (typeof text !== 'string' || !/^(?:\d{1,39}|0x[\da-f]{1,32})$/i.test(text.trim())) return null;
  const mask = BigInt(text);
  if (mask >= 1n << 128n) return null;
  return Array.from({ length: 128 }, (_, i) => i + 1).filter((band) => (mask & (1n << BigInt(band - 1))) !== 0n);
}

function nrBandList(value: unknown): number[] | null {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  return text === '' || text === '0' ? [] : bandNumbers(text.split(','), 255);
}

function cellLock(value: unknown, radio: Radio): Cell | null | undefined {
  if (typeof value !== 'string') return undefined;
  if (!value.trim()) return null;
  const parts = value.split(',').map((part) => part.trim());
  if (parts.length !== (radio === 'NR' ? 3 : 2)) return undefined;
  if (parts.every((part) => part === '0')) return null;
  return parseCell(radio, parts[0], parts[1], parts[2]) ?? undefined;
}

export function readCellular(value: Record<string, unknown>): CellularReadback {
  return {
    preferredMode: isMode(value.net_select) ? value.net_select : null,
    lteBands: lteBandMask(value.lte_band_lock),
    nrSaBands: nrBandList(value.nr5g_sa_band_lock),
    nrNsaBands: nrBandList(value.nr5g_nsa_band_lock),
    lteCell: cellLock(value.lock_lte_cell, 'LTE'),
    nrCell: cellLock(value.lock_nr_cell, 'NR'),
  };
}

export function isAppliedSa(actual: CellularReadback | undefined, servingMode: string | null | undefined): boolean {
  return actual?.preferredMode === 'Only_5G' && /^(?:5G\s*)?SA$/i.test(servingMode ?? '');
}

export function canApply(action: CellularAction, capabilities: CellularCapabilities, actual: CellularReadback,
  servingMode?: string | null): boolean {
  switch (action.kind) {
    case 'mode': return capabilities.modes.includes(action.mode) && action.mode !== actual.preferredMode;
    case 'bands': {
      const allowed = new Set(action.radio === 'LTE' ? capabilities.lteBands : capabilities.nrSaBands);
      return (action.radio === 'LTE' || isAppliedSa(actual, servingMode))
        && action.bands.length > 0 && action.bands.every((band) => allowed.has(band));
    }
    case 'cell': return action.cell.radio === 'LTE' ? capabilities.lteBands.length > 0 : capabilities.nrSaBands.includes(action.cell.band);
    case 'clear-cell': return action.radio === 'LTE' ? capabilities.lteBands.length > 0 : capabilities.nrSaBands.length > 0;
    case 'clear-bands': return capabilities.lteBands.length > 0 || capabilities.nrSaBands.length > 0;
  }
}

export function cellularRequest(action: CellularAction) {
  switch (action.kind) {
    case 'mode': return { path: '/modem/network-mode', method: 'PUT', payload: { net_select: action.mode } };
    case 'bands': {
      if (action.radio === 'NR') return { path: '/cell/band/nr', method: 'POST', payload: {
        nr5g_type: 'SA', nr5g_band: [...action.bands].sort((a, b) => a - b).join(','),
      } };
      const mask = action.bands.reduce((bits, band) => bits | (1n << BigInt(band - 1)), 0n);
      return { path: '/cell/band/lte', method: 'POST', payload: {
        is_lte_band: '1', lte_band_mask: mask.toString(), is_gw_band: '0', gw_band_mask: '0',
      } };
    }
    case 'clear-bands': return { path: '/cell/band/reset', method: 'POST', payload: {} };
    case 'cell':
    case 'clear-cell': {
      const cell = action.kind === 'cell' ? action.cell : null;
      const radio = action.kind === 'cell' ? action.cell.radio : action.radio;
      if (radio === 'NR') {
        return { path: '/cell/lock/nr', method: 'POST', payload: {
          lock_nr_pci: String(cell?.pci ?? 0),
          lock_nr_earfcn: String(cell?.channel ?? 0),
          lock_nr_cell_band: String(cell?.radio === 'NR' ? cell.band : 0),
        } };
      }
      return { path: '/cell/lock/lte', method: 'POST', payload: {
        lock_lte_pci: String(cell?.pci ?? 0), lock_lte_earfcn: String(cell?.channel ?? 0),
      } };
    }
  }
}

export type ReadbackOutcome = 'matched' | 'different' | 'missing';

export function readbackOutcome(action: CellularAction, actual: CellularReadback | undefined): ReadbackOutcome {
  if (!actual) return 'missing';
  switch (action.kind) {
    case 'mode':
      if (actual.preferredMode === null) return 'missing';
      return action.mode === actual.preferredMode ? 'matched' : 'different';
    case 'bands': {
      const bands = action.radio === 'LTE' ? actual.lteBands : actual.nrSaBands;
      if (bands === null) return 'missing';
      const reported = new Set(bands);
      return bands.length === action.bands.length && action.bands.every((band) => reported.has(band)) ? 'matched' : 'different';
    }
    case 'cell': {
      const expected = action.cell;
      const cell = expected.radio === 'LTE' ? actual.lteCell : actual.nrCell;
      if (cell === undefined) return 'missing';
      const matched = cell && cell.pci === expected.pci && cell.channel === expected.channel
        && (expected.radio === 'LTE' || (cell.radio === 'NR' && cell.band === expected.band));
      return matched ? 'matched' : 'different';
    }
    case 'clear-cell': {
      const cell = action.radio === 'LTE' ? actual.lteCell : actual.nrCell;
      if (cell === undefined) return 'missing';
      return cell === null ? 'matched' : 'different';
    }
    case 'clear-bands': {
      const locks = [actual.lteBands, actual.nrSaBands, actual.nrNsaBands];
      if (locks.some((bands) => bands !== null && bands.length > 0)) return 'different';
      return locks.every((bands) => bands !== null) ? 'matched' : 'missing';
    }
  }
}
