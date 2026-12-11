import { Button, Checkbox } from '@magpie-ui/react';
import { useState } from 'react';
import { localizeError } from '../api';
import { Card, Stat } from '../components';
import { formatClock } from '../format';
import { useLocale, type Translate } from '../locale';
import { PageHeader } from '../screens/PageParts';
import { canControlCharge, chargePauseText, InvalidChargeControl, policyChanges, validChargeLimit, type ChargePolicy, type ChargeUpdate } from './chargeControl';
import { useChargeControl } from './useChargeControl';

type ChargeState = ReturnType<typeof useChargeControl>;

function mutationMessage(mutation: NonNullable<ChargeState['mutation']>, t: Translate) {
  if (mutation.kind === 'saving') return t('正在提交并重新读取设备', 'Submitting and reading the device again');
  if (mutation.kind === 'confirmed') return t('设备回读已确认变更', 'The device readback confirmed the change');
  switch (mutation.reason) {
    case 'interrupted':
      return t('提交确认中断，请核对当前设置', 'Confirmation was interrupted. Check the current settings.');
    case 'unconfirmed':
      return t('设备回读未确认本次变更，请核对当前设置', 'The device readback did not confirm the change. Check the current settings.');
    case 'no-readback':
      return t('未取得提交后的设备回读，请核对当前设置', 'No device readback was available after submission. Check the current settings.');
    case 'write-failed': {
      const detail = localizeError(mutation.error, t, t('设备请求失败', 'Device request failed.'));
      const failure = t(`充电控制提交失败。${detail}`, `Could not submit the charge control change. ${detail}`);
      return mutation.readback ? failure : t(`${failure}。结果待回读`, `${failure} The outcome is pending device readback.`);
    }
  }
}

function readError(error: unknown, t: Translate) {
  if (error instanceof InvalidChargeControl) {
    return t('设备充电控制回读无效', 'The device returned an invalid charge control reading.');
  }
  return localizeError(error, t, t('设备请求失败', 'Device request failed.'));
}

function ChargeReadout({ reading, stale, error, mutation }: ChargeState) {
  const { t } = useLocale();
  return <Card title={t('设备回读', 'Device readback')}>
    {reading ? <ChargeStats reading={reading} stale={stale} /> : !error &&
      <p role="status">{t('正在读取设备充电状态', 'Reading the device charging status')}</p>}
    {error && <p className="hint-box error" role="status">{t('充电状态读取失败。', 'Could not read charging status. ')}{readError(error.cause, t)}</p>}
    {mutation && <p className={mutation.kind === 'error' ? 'hint-box error' : 'hint-box'} role="status">{mutationMessage(mutation, t)}</p>}
  </Card>;
}

function ChargeStats({ reading, stale }: { reading: NonNullable<ChargeState['reading']>; stale?: boolean }) {
  const { locale, t } = useLocale();
  const unknown = t('未知', 'Unknown');
  const batteryStatus = new Map([
    ['Charging', t('正在充电', 'Charging')], ['Discharging', t('电池放电', 'Discharging')],
    ['Full', t('已充满', 'Full')], ['Not charging', t('未充电', 'Not charging')],
  ]);
  const { control, charger, receivedAt } = reading;
  const plugged = charger?.plugged ?? (control.battery_status === 'Charging' ? true : null);
  const time = formatClock(receivedAt, locale);
  return <>
    <div className="detail-stats">
      <Stat label={t('外接电源', 'External power')} value={plugged === null ? unknown : plugged ? t('已连接', 'Connected') : t('未连接', 'Disconnected')} />
      <Stat label={t('实际充电状态', 'Actual charging status')} value={batteryStatus.get(control.battery_status ?? '') ?? unknown} />
      <Stat label={t('当前电量', 'Current battery level')} value={control.capacity == null ? unknown : `${control.capacity}%`} />
      <Stat label={t('充电控制状态', 'Charge control status')} value={chargePauseText(control, t)} />
      <Stat label={t('当前生效上限', 'Active charge limit')} value={control.charge_limit_enabled ? `${control.charge_limit}%` : t('已关闭', 'Off')} />
      <Stat label={t('回差', 'Hysteresis')} value={t(`${control.hysteresis} 个百分点`, `${control.hysteresis} percentage points`)} />
      <Stat label={t('手动覆盖', 'Manual override')} value={control.manual_override ? t('生效', 'Active') : t('未启用', 'Inactive')} />
    </div>
    <p className="muted small">{t(`设备读数接收于 ${time}`, `Device reading received at ${time}`)}{stale && t(' · 旧读数', ' · Stale reading')}</p>
    {control.last_error && <p className="hint-box error" role="status">{t('设备充电控制失败。', 'Device charge control failed. ')}{control.last_error}</p>}
  </>;
}

type PolicyDraft = { kind: 'editing'; baseline: ChargePolicy; next: ChargePolicy } | { kind: 'conflict' };

function ChargeActions({ reading, stale, mutation, apply }: ChargeState & { reading: NonNullable<ChargeState['reading']> }) {
  const { t } = useLocale();
  const [draft, setDraft] = useState<PolicyDraft | null>(null);
  const { control, charger } = reading;
  const editing = draft?.kind === 'editing' ? draft : null;
  const conflict = editing && policyChanges(editing.baseline, control) !== null;
  if (conflict) setDraft({ kind: 'conflict' });
  const policy = conflict ? control : editing?.next ?? control;
  const { charge_limit: limit, charge_limit_enabled: enabled } = policy;
  const unavailable = !canControlCharge(control, charger);
  const disabled = unavailable || stale || mutation?.kind === 'saving';
  const manualAction = control.charging_stopped ? t('恢复充电', 'Resume charging') : t('停止充电', 'Stop charging');
  const update = policyChanges(control, policy);

  function edit(next: ChargePolicy) {
    const baseline = { charge_limit: control.charge_limit, charge_limit_enabled: control.charge_limit_enabled };
    setDraft(policyChanges(baseline, next) ? { kind: 'editing', baseline, next } : null);
  }

  function confirm(update: ChargeUpdate, prompt: string) {
    if (disabled || !window.confirm(prompt)) return;
    setDraft(null);
    void apply(update);
  }

  return (
    <>
      {unavailable && <p className="hint-box">{t('设备回读不完整或不一致，暂时无法变更策略。', 'Device readings are incomplete or inconsistent. Changes are unavailable.')}</p>}
      <Card title={t('充电策略', 'Charging policy')}>
        <label className="inline">
          <Checkbox checked={enabled} disabled={disabled}
            onCheckedChange={(value) => edit({ charge_limit_enabled: value === true, charge_limit: limit })} />
          {t('启用充电上限', 'Enable charge limit')}
        </label>
        <label className="field">
          <span>{t(`待应用上限 ${limit}%`, `Charge limit to apply: ${limit}%`)}</span>
          <input type="range" min={50} max={100} step={1} value={limit} disabled={disabled || !enabled}
            onChange={(event) => edit({ charge_limit_enabled: enabled, charge_limit: event.target.valueAsNumber })} />
        </label>
        <p className="muted small">{t(`启用后，达到上限时暂停。降到上限减去 ${control.hysteresis} 个百分点时恢复。`,
          `When enabled, charging pauses at the limit and resumes ${control.hysteresis} percentage points below it.`)}</p>
        {draft?.kind === 'conflict' && <p className="hint-box" role="status">{t('设备充电策略已更新，请重新编辑。', 'The device charging policy changed. Edit it again to continue.')}</p>}
        <Button type="button" className="primary" disabled={disabled || !update || !validChargeLimit(limit)}
          onClick={() => {
            if (update) confirm(update, enabled
              ? t(`确认将充电上限设为 ${limit}%？此操作会清除手动覆盖。`, `Set the charge limit to ${limit}%? This clears the manual override.`)
              : t('确认关闭充电上限？此操作会清除手动覆盖。', 'Turn off the charge limit? This clears the manual override.'));
          }}>
          {t('应用充电策略', 'Apply charging policy')}
        </Button>
      </Card>
      <Card title={t('手动控制', 'Manual control')}>
        <p className="muted small">{t('手动停止会覆盖上限策略。恢复充电会清除该覆盖，启用的上限策略仍会继续运行。', 'Stopping charging manually overrides the charge limit. Resuming clears the override and leaves an enabled charge limit in effect.')}</p>
        <Button type="button" className="primary" disabled={disabled}
          onClick={() => confirm({ charging_stopped: !control.charging_stopped }, t(`确认${manualAction}？`, `${manualAction}?`))}>
          {manualAction}
        </Button>
      </Card>
    </>
  );
}

export function ChargePage({ demo }: { demo: boolean }) {
  const { t } = useLocale();
  const state = useChargeControl(!demo);
  return (
    <div className="screen">
      <PageHeader title={t('充电控制', 'Charge control')} back="health" />
      {demo ? <p className="hint-box">{t('演示模式。连接设备后可读取并调整充电策略。', 'Demo mode. Connect to a device to view and adjust its charging policy.')}</p> : <>
        <ChargeReadout {...state} />
        {state.reading && <ChargeActions {...state} reading={state.reading} />}
      </>}
    </div>
  );
}
