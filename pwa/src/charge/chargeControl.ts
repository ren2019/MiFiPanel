import type { Translate } from '../locale';

export interface ChargePolicy {
  charge_limit_enabled: boolean;
  charge_limit: number;
}

type ChargePolicyChange = ChargePolicy | Pick<ChargePolicy, 'charge_limit_enabled'> | Pick<ChargePolicy, 'charge_limit'>;

export type ChargeUpdate = ChargePolicyChange | { charging_stopped: boolean };

export function policyChanges(before: ChargePolicy, after: ChargePolicy): ChargePolicyChange | null {
  const limitChanged = before.charge_limit !== after.charge_limit;
  const enabledChanged = before.charge_limit_enabled !== after.charge_limit_enabled;
  if (limitChanged && enabledChanged) return { charge_limit: after.charge_limit, charge_limit_enabled: after.charge_limit_enabled };
  if (limitChanged) return { charge_limit: after.charge_limit };
  if (enabledChanged) return { charge_limit_enabled: after.charge_limit_enabled };
  return null;
}

export function validChargeLimit(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 50 && value <= 100;
}

export class InvalidChargeControl extends Error {}

export function parseChargeControl(raw: unknown) {
  if (raw === null || typeof raw !== 'object') throw new InvalidChargeControl('设备充电控制回读无效');
  const value: Record<string, unknown> = Object.fromEntries(Object.entries(raw));
  const { available, battery_available, charger_available, charging_stopped, battery_status,
    capacity, charge_limit_enabled, charge_limit, hysteresis, manual_override, last_error } = value;
  if (typeof available !== 'boolean' || typeof battery_available !== 'boolean' ||
      typeof charger_available !== 'boolean' ||
      (charging_stopped !== null && typeof charging_stopped !== 'boolean') ||
      (battery_status !== null && typeof battery_status !== 'string') ||
      (capacity !== null && (typeof capacity !== 'number' || !Number.isInteger(capacity) || capacity < 0 || capacity > 100)) ||
      typeof charge_limit_enabled !== 'boolean' || !validChargeLimit(charge_limit) ||
      typeof hysteresis !== 'number' || !Number.isInteger(hysteresis) || hysteresis < 1 || hysteresis > 20 ||
      typeof manual_override !== 'boolean' || (last_error !== null && typeof last_error !== 'string')) {
    throw new InvalidChargeControl('设备充电控制回读无效');
  }
  return { available, battery_available, charger_available, charging_stopped, battery_status,
    capacity, charge_limit_enabled, charge_limit, hysteresis, manual_override, last_error };
}

export function parseCharger(value: unknown) {
  if (value === null || typeof value !== 'object') throw new Error('设备供电回读无效');
  const mode = 'direct_power_supply_mode' in value ? value.direct_power_supply_mode : undefined;
  const connected = 'charger_connect' in value ? value.charger_connect : undefined;
  return {
    stopped: mode === 'enable' ? true : mode === 'disable' ? false : null,
    plugged: connected === 1 || connected === '1' ? true : connected === 0 || connected === '0' ? false : null,
  };
}

export type ChargeControl = ReturnType<typeof parseChargeControl>;
export type Charger = ReturnType<typeof parseCharger>;

export function canControlCharge(control: ChargeControl, charger: Charger | null): boolean {
  return control.available && control.battery_available && control.capacity !== null &&
    control.charger_available && charger?.stopped != null && charger.stopped === control.charging_stopped;
}

export function chargePauseText(control: ChargeControl, t: Translate = (zh) => zh) {
  if (control.charging_stopped === null) return t('未知', 'Unknown');
  if (!control.charging_stopped) return t('允许充电', 'Charging allowed');
  if (control.manual_override) return t('手动停止', 'Manually stopped');
  if (control.charge_limit_enabled && control.capacity !== null) {
    if (control.capacity >= control.charge_limit) return t('达到上限，已暂停', 'Paused at the charge limit');
    if (control.capacity > control.charge_limit - control.hysteresis) return t('上限策略暂停 · 回差区间', 'Paused by the charge limit · Within the hysteresis range');
  }
  return t('已停止 · 原因未知', 'Stopped · Reason unknown');
}

export function confirmedBy(control: ChargeControl, update: ChargeUpdate): boolean {
  if ('charging_stopped' in update) {
    return control.charging_stopped === update.charging_stopped && control.manual_override === update.charging_stopped;
  }
  return !control.manual_override &&
    (!('charge_limit' in update) || control.charge_limit === update.charge_limit) &&
    (!('charge_limit_enabled' in update) || control.charge_limit_enabled === update.charge_limit_enabled);
}
