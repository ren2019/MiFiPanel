import { Button, Checkbox, Input, NativeSelect } from '@magpie-ui/react';
import { useState } from 'react';
import { api, localizeError } from '../api';
import { Card, Stat } from '../components';
import { carrierRoleLabel } from '../format';
import { reading, sourceLabel } from '../health';
import { translate, useLocale, type Locale, type Translate } from '../locale';
import { Limitation, PageHeader } from '../screens/PageParts';
import { usePageRead } from '../screens/usePageRead';
import type { CarrierReading, ConnectionState, Dashboard, SignalInfo, SourceFreshness } from '../types';
import {
  canApply, CellularCapabilitiesError, isAppliedSa, isMode, modeNames, parseCell,
  type CellularAction, type CellularCapabilities, type Radio,
} from './cellular';
import { useCellularOperation, type OperationDescription } from './useCellularOperation';
import './cellular.css';

type Submit = (action: CellularAction, description: OperationDescription) => void;

function bandLabel(radio: Radio, band: number) {
  return radio === 'NR' ? `n${band}` : `B${band}`;
}

function bandList(radio: Radio, bands: number[] | null | undefined, locale: Locale) {
  if (!bands) return translate(locale, '设备未报告', 'Not reported');
  return bands.length ? bands.map((band) => bandLabel(radio, band)).join(translate(locale, '、', ', '))
    : translate(locale, '自动', 'Automatic');
}

function cellReadout(cell: ReturnType<typeof parseCell> | undefined, locale: Locale) {
  if (cell === undefined) return translate(locale, '设备未报告', 'Not reported');
  if (cell === null) return translate(locale, '自动', 'Automatic');
  return `PCI ${cell.pci} · ${translate(locale, '信道', 'Channel')} ${cell.channel}${cell.radio === 'NR' ? ` · n${cell.band}` : ''}`;
}

function modeName(mode: keyof typeof modeNames, locale: Locale) {
  if (locale === 'en' && mode === 'Only_LTE') return '4G only';
  if (locale === 'en' && mode === 'Only_WCDMA') return '3G only';
  return modeNames[mode];
}

function BandChooser({ radio, available, disabled, appliedSa, submit }: {
  radio: Radio;
  available: number[];
  disabled: boolean;
  appliedSa: boolean;
  submit: Submit;
}) {
  const { t } = useLocale();
  const [draft, setDraft] = useState<number[]>([]);
  const drafted = new Set(draft);
  const selected = available.filter((band) => drafted.has(band));
  return (
    <Card title={t(`${radio} 频段锁定`, `${radio} band lock`)}>
      {radio === 'NR' && <p className="muted small">{t('需要首选模式为 5G SA，并且设备当前驻留在 SA 网络。', 'Requires 5G SA as the preferred mode and an active connection to an SA network.')}</p>}
      {available.length > 0 ? <fieldset disabled={disabled || (radio === 'NR' && !appliedSa)} className="cellular-options">
        <legend className="field-label">{t('待应用频段', 'Bands to apply')}</legend>
        <div className="cellular-bands">
          {available.map((band) => <label key={band}>
            <Checkbox checked={drafted.has(band)} onCheckedChange={(value) =>
              setDraft(value === true ? [...selected, band] : selected.filter((value) => value !== band))} />
            {bandLabel(radio, band)}
          </label>)}
        </div>
        <Button type="button" className="subtle-button" variant="outline" disabled={!selected.length} onClick={() =>
          submit({ kind: 'bands', radio, bands: selected }, [`锁定 ${radio} 频段 ${bandList(radio, selected, 'zh-CN')}`, `Lock ${radio} bands ${bandList(radio, selected, 'en')}`])}>
          {t(`应用 ${radio} 频段`, `Apply ${radio} bands`)}
        </Button>
      </fieldset> : <p className="muted small">{t('没有可用频段。', 'No bands available.')}</p>}
    </Card>
  );
}

function ManualCell({ radio, available, disabled, submit }: {
  radio: Radio;
  available: number[];
  disabled: boolean;
  submit: Submit;
}) {
  const { t } = useLocale();
  const [pci, setPci] = useState('');
  const [channel, setChannel] = useState('');
  const [band, setBand] = useState('');
  const cell = parseCell(radio, pci, channel, band);
  const valid = cell && (cell.radio === 'LTE' || available.includes(cell.band));
  return (
    <Card title={t(`手动锁定 ${radio} 小区`, `Manual ${radio} cell lock`)}>
      <fieldset className="cellular-options" disabled={disabled || !available.length}>
        <div className="cellular-fields">
          <label className="field"><span>PCI</span>
            <Input inputMode="numeric" value={pci} onChange={(event) => setPci(event.target.value)} />
          </label>
          <label className="field"><span>{radio === 'NR' ? 'NR-ARFCN' : 'EARFCN'}</span>
            <Input inputMode="numeric" value={channel} onChange={(event) => setChannel(event.target.value)} />
          </label>
          {radio === 'NR' && <label className="field"><span>{t('频段', 'Band')}</span>
            <NativeSelect value={band} onChange={(event) => setBand(event.target.value)}>
              <option value="">{t('请选择', 'Select an option')}</option>
              {available.map((value) => <option key={value} value={value}>{bandLabel(radio, value)}</option>)}
            </NativeSelect>
          </label>}
        </div>
        <Button className="subtle-button" variant="outline" type="button" disabled={!valid} onClick={() => {
          if (cell) submit({ kind: 'cell', cell }, [`锁定 ${radio} 小区 ${cellReadout(cell, 'zh-CN')}`, `Lock ${radio} cell ${cellReadout(cell, 'en')}`]);
        }}>{t(`应用手动 ${radio} 小区`, `Apply manual ${radio} cell lock`)}</Button>
      </fieldset>
    </Card>
  );
}

function ServingCells({ carriers, allowed, submit }: {
  carriers: CarrierReading[];
  allowed: (action: CellularAction) => boolean;
  submit: Submit;
}) {
  const { t } = useLocale();
  return (
    <Card title={t('载波与当前小区', 'Carriers and serving cells')}>
      {carriers.length ? <ul className="cellular-carriers">
        {carriers.map((carrier) => {
          const band = /^n(\d+)$/i.exec(carrier.band)?.[1];
          const cell = parseCell(carrier.radio, carrier.pci, carrier.channel, band);
          return (
            <li key={`${carrier.radio}:${carrier.band}:${carrier.pci}:${carrier.channel}`}>
              <div>
                <strong>{carrier.radio} {carrier.band} · {carrierRoleLabel(carrier.role, t)}</strong>
                <div className="muted small">PCI {carrier.pci ?? t('缺测', 'No reading')} · {t('信道', 'Channel')} {carrier.channel ?? t('缺测', 'No reading')}</div>
                {carrier.uplink !== undefined && <div className="muted small">{carrier.uplink ? t('上行已配置', 'Uplink configured') : t('上行未配置', 'Uplink not configured')}</div>}
              </div>
              <Button type="button" className="subtle-button" variant="outline" disabled={!cell || !allowed({ kind: 'cell', cell })} onClick={() => {
                if (cell) submit({ kind: 'cell', cell }, [`锁定当前 ${carrier.radio} 小区 ${cellReadout(cell, 'zh-CN')}`, `Lock current ${carrier.radio} cell ${cellReadout(cell, 'en')}`]);
              }}>{t('锁定当前小区', 'Lock serving cell')}</Button>
            </li>
          );
        })}
      </ul> : <p className="muted small">{t('设备未提供载波明细。', 'The device did not report carrier details.')}</p>}
    </Card>
  );
}

function NetworkMode({ modes, disabled, allowed, submit }: {
  modes: CellularCapabilities['modes'];
  disabled: boolean;
  allowed: (action: CellularAction) => boolean;
  submit: Submit;
}) {
  const { locale, t } = useLocale();
  const [mode, setMode] = useState('');
  const applyMode = isMode(mode) ? { kind: 'mode', mode } satisfies CellularAction : null;
  return (
    <Card title={t('网络模式', 'Network mode')}>
      <div className="cellular-options">
        <label className="field"><span>{t('待应用模式', 'Mode to apply')}</span>
          <NativeSelect value={applyMode && modes.includes(applyMode.mode) ? mode : ''} disabled={disabled} onChange={(event) => setMode(event.target.value)}>
            <option value="">{t('请选择', 'Select an option')}</option>
            {modes.map((value) => <option key={value} value={value}>{modeName(value, locale)}</option>)}
          </NativeSelect>
        </label>
        <Button className="subtle-button" variant="outline" type="button" disabled={!applyMode || !allowed(applyMode)} onClick={() => {
          if (applyMode) submit(applyMode, [`切换网络模式为 ${modeName(applyMode.mode, 'zh-CN')}`, `Switch network mode to ${modeName(applyMode.mode, 'en')}`]);
        }}>{t('应用网络模式', 'Apply network mode')}</Button>
      </div>
    </Card>
  );
}

function Readbacks({ signal, source, offline }: {
  signal?: SignalInfo | null;
  source?: SourceFreshness;
  offline: boolean;
}) {
  const { locale, t } = useLocale();
  const actual = signal?.cellular;
  return (
    <>
      <Card title={t('当前驻留', 'Current network')}>
        <div className="detail-stats">
          <Stat label={t('制式', 'Radio technology')} value={reading(signal?.network_type, source, offline, locale)} />
          <Stat label={t('频段', 'Band')} value={reading(signal?.band, source, offline, locale)} />
        </div>
      </Card>
      <Card title={t('设备回读的配置', 'Configuration read from device')}>
        <div className="detail-stats">
          <Stat label={t('首选网络模式', 'Preferred network mode')} value={actual?.preferredMode ? modeName(actual.preferredMode, locale) : t('设备未报告', 'Not reported')} />
          <Stat label={t('LTE 频段锁定', 'LTE band lock')} value={bandList('LTE', actual?.lteBands, locale)} />
          <Stat label={t('NR SA 频段锁定', 'NR SA band lock')} value={bandList('NR', actual?.nrSaBands, locale)} />
          <Stat label={t('NR NSA 频段锁定', 'NR NSA band lock')} value={bandList('NR', actual?.nrNsaBands, locale)} />
          <Stat label={t('LTE 小区锁定', 'LTE cell lock')} value={cellReadout(actual?.lteCell, locale)} />
          <Stat label={t('NR 小区锁定', 'NR cell lock')} value={cellReadout(actual?.nrCell, locale)} />
        </div>
        <p className="muted small">{sourceLabel(source, offline && !!actual, locale)}</p>
      </Card>
    </>
  );
}

function capabilitiesError(error: unknown, t: Translate) {
  if (error instanceof CellularCapabilitiesError) {
    return error.reason === 'missing'
      ? t(error.message, 'The device did not report cellular capabilities.')
      : t(error.message, 'The device reported incomplete cellular capabilities.');
  }
  return localizeError(error, t, t('读取失败', 'Read failed.'));
}

function CellularNotices({ demo, offline, fresh, result, feedback }: {
  demo: boolean;
  offline: boolean;
  fresh: boolean;
  result: ReturnType<typeof usePageRead<CellularCapabilities>>['result'];
  feedback: string;
}) {
  const { t } = useLocale();
  return (
    <>
      {demo && <Limitation label={t('演示模式', 'Demo mode')}>{t('连接设备后可读取固件能力和锁定配置。', 'Connect to a device to view its firmware capabilities and lock configuration.')}</Limitation>}
      {!demo && result.kind === 'loading' && <p className="muted small" role="status">{t('正在读取固件能力…', 'Reading firmware capabilities…')}</p>}
      {!demo && result.kind === 'error' && <p className="hint-box error" role="alert">{t('固件能力读取失败，已禁用变更。', 'Could not read firmware capabilities. Changes are disabled. ')}
        {capabilitiesError(result.error, t)}</p>}
      {offline && <p className="hint-box" role="status">{t('管理连接不可用，保留上次读数。', 'The management connection is unavailable. Showing the last reading.')}</p>}
      {!demo && !offline && !fresh && <p className="hint-box" role="status">{t('等待新的蜂窝网络读数，变更暂不可用。', 'Changes are unavailable while waiting for a fresh cellular reading.')}</p>}
      {feedback && <p className="hint-box" role="status">{feedback}</p>}
    </>
  );
}

function ClearLocks({ allowed, submit }: {
  allowed: (action: CellularAction) => boolean;
  submit: Submit;
}) {
  const { t } = useLocale();
  return (
    <Card title={t('解除锁定', 'Clear locks')}>
      <p className="muted small">{t('解除频段锁后，请核对设备回读的首选模式。', 'After clearing band locks, check the preferred mode reported by the device.')}</p>
      <div className="action-buttons">
        <Button type="button" className="subtle-button" variant="outline" disabled={!allowed({ kind: 'clear-bands' })}
          onClick={() => submit({ kind: 'clear-bands' }, ['解除频段锁定', 'Clear band locks'])}>{t('解除频段锁定', 'Clear band locks')}</Button>
        {(['LTE', 'NR'] satisfies Radio[]).map((radio) => (
          <Button key={radio} type="button" className="subtle-button" variant="outline" disabled={!allowed({ kind: 'clear-cell', radio })}
            onClick={() => submit({ kind: 'clear-cell', radio }, [`解除 ${radio} 小区锁定`, `Clear ${radio} cell lock`])}>{t(`解除 ${radio} 小区锁定`, `Clear ${radio} cell lock`)}</Button>
        ))}
      </div>
    </Card>
  );
}

function latestCellularDashboard(data: Dashboard | null, readback?: Dashboard) {
  const readbackSample = readback?.sources?.signal?.sampled_at_ms;
  const pollSample = data?.sources?.signal?.sampled_at_ms;
  // A failed poll can reuse the timestamp with stale metadata.
  return readbackSample != null && (pollSample == null || readbackSample > pollSample) ? readback : data;
}

export function CellularSettings({ data, demo, connection, refresh }: {
  data: Dashboard | null;
  demo: boolean;
  connection: ConnectionState;
  refresh: () => Promise<void>;
}) {
  const { t } = useLocale();
  const { result, reload } = usePageRead(api.cellularCapabilities, !demo);
  const capabilities = result.kind === 'ready' ? result.data : null;
  const lteBands = capabilities?.lteBands ?? [];
  const nrBands = capabilities?.nrSaBands ?? [];
  const offline = !demo && connection !== 'online';
  const { locked, feedback, reread, write, readback } = useCellularOperation({ source: data?.sources?.signal, offline, refresh });
  const displayed = latestCellularDashboard(data, readback);
  const signal = displayed?.signal;
  const actual = signal?.cellular;
  const appliedSa = isAppliedSa(actual, signal?.network_type);
  const source = displayed?.sources?.signal;
  const fresh = !offline && source?.stale === false && source.sampled_at_ms != null;
  const disabled = demo || !capabilities || !actual || !fresh || locked;
  const allowed = (action: CellularAction) => !disabled && canApply(action, capabilities, actual, signal?.network_type);
  const submit: Submit = (action, description) => {
    if (allowed(action)) void write(action, description);
  };

  return (
    <div className="screen">
      <PageHeader title={t('蜂窝模式与锁定', 'Cellular modes and locks')} back="management" action={!demo && <Button type="button" className="subtle-button" variant="outline" onClick={() => {
        reload();
        reread();
      }}>{t('重新读取', 'Read again')}</Button>} />
      <CellularNotices demo={demo} offline={offline} fresh={fresh} result={result} feedback={feedback} />
      <Readbacks signal={signal} source={source} offline={offline} />
      {capabilities && <p className="muted small">{t('可选项来自 OpenUI 提供的 U60 能力表。', 'Available options come from the U60 capability list provided by OpenUI.')}</p>}
      <NetworkMode modes={capabilities?.modes ?? []} disabled={disabled} allowed={allowed} submit={submit} />
      <BandChooser radio="LTE" available={lteBands} disabled={disabled} appliedSa={appliedSa} submit={submit} />
      <BandChooser radio="NR" available={nrBands} disabled={disabled} appliedSa={appliedSa} submit={submit} />
      <ServingCells carriers={signal?.carriers ?? []} allowed={allowed} submit={submit} />
      <ManualCell radio="LTE" available={lteBands} disabled={disabled} submit={submit} />
      <ManualCell radio="NR" available={nrBands} disabled={disabled} submit={submit} />
      <ClearLocks allowed={allowed} submit={submit} />
    </div>
  );
}
