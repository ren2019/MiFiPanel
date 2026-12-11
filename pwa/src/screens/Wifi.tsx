import { Button, Checkbox, Input, NativeSelect } from '@magpie-ui/react';
import { ExternalLink, Router, Users } from 'lucide-react';
import { Card, Stat } from '../components';
import { formatClock } from '../format';
import { useLocale, type Translate } from '../locale';
import { openUiPanelUrl } from '../profiles';
import { useWifi } from '../useWifi';
import type { ClientInfo } from '../types';
import {
  bandName, channels, copyWifiBand, dfsChannels, fieldLabel, isPassword, passwordKey,
  radioKey, settingText, updateDraft, validateWifiDraft,
} from '../wifi';
import type { WifiBand, WifiDraft, WifiKey, WifiSnapshot } from '../wifi';
import { Limitation, PageHeader, PageLink } from './PageParts';

type Editor = { observed: WifiSnapshot; draft: WifiDraft; disabled: boolean; change: (key: WifiKey, value: string) => void };

type FieldProps = { editor: Editor; name: WifiKey };

function Field({ editor, name }: FieldProps) {
  const { t } = useLocale();
  const configured = editor.observed.configured[name];
  if (configured === undefined) return <Unavailable name={name} />;
  const entry = editor.draft[name];
  const password = isPassword(name);
  const copied = entry?.kind === 'copy-password';
  const passwordHint = copied ? t('已排入复制草稿', 'Password copy queued in draft') : t('已设置 · 留空保留', 'Password set · Leave blank to keep it');
  const power = name.startsWith('txpower_');
  const value = entry?.kind === 'value' ? entry.value : password ? '' : configured;
  return <>
    <label className="field"><span>{fieldLabel(name, t)}{power && t('（%）', ' (%)')}</span>
      <Input type={password ? 'password' : 'text'} autoComplete={password ? 'new-password' : 'off'}
        inputMode={power ? 'numeric' : undefined}
        disabled={editor.disabled} value={value} onChange={(event) => editor.change(name, event.target.value)}
        placeholder={password ? passwordHint : undefined} />
    </label>
    {copied && <Button type="button" className="subtle-button" variant="outline" disabled={editor.disabled}
      onClick={() => editor.change(name, '')}>{t('取消复制密码', 'Cancel password copy')}</Button>}
  </>;
}

function Unavailable({ name }: { name: WifiKey }) {
  const { t } = useLocale();
  return <p className="small muted">{fieldLabel(name, t)} · {t('本固件未提供可编辑值', 'This firmware provides no editable value')}</p>;
}

function ToggleField({ editor, name, inverted = false }: FieldProps & { inverted?: boolean }) {
  const { t } = useLocale();
  const configured = editor.observed.configured[name];
  if (configured === undefined) return <Unavailable name={name} />;
  const entry = editor.draft[name];
  const value = entry?.kind === 'value' ? entry.value : configured;
  return <label className="wifi-toggle">
    <Checkbox disabled={editor.disabled} checked={value === (inverted ? '0' : '1')}
      onCheckedChange={(checked) => editor.change(name, (checked === true) !== inverted ? '1' : '0')} /> {fieldLabel(name, t)}
  </label>;
}

function SelectField({ editor, name, options }: FieldProps & { options: { value: string; label: string }[] }) {
  const { t } = useLocale();
  const configured = editor.observed.configured[name];
  const label = fieldLabel(name, t);
  if (configured === undefined) return <Unavailable name={name} />;
  if (options.length === 0) return <p className="small muted">{label} · {configured} · {t('本固件未返回可选值', 'This firmware reported no available options')}</p>;
  const entry = editor.draft[name];
  const value = entry?.kind === 'value' ? entry.value : configured;
  return <div className="field"><label className="field-label" htmlFor={name}>{label}</label>
    <NativeSelect id={name} disabled={editor.disabled} value={value} onChange={(event) => editor.change(name, event.target.value)}>
      {!options.some((option) => option.value === value) && <option disabled value={value}>{value}</option>}
      {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
    </NativeSelect>
  </div>;
}

function different(configured?: string, actual?: string): boolean {
  return Boolean(configured && actual && configured !== actual);
}

function Runtime({ observed, configured }: { observed: WifiSnapshot['bands'][number]; configured: WifiSnapshot['configured'] }) {
  const { t } = useLocale();
  const { band, channel, width, clients, standards, hwmode } = observed;
  const configuredChannel = configured[`channel_${band}`];
  const configuredWidth = configured[`htmode_${band}`];
  const configuredChannelLabel = configuredChannel === 'auto' ? t('自动', 'Auto') : configuredChannel;
  const channelDiffers = configuredChannel !== 'auto' && different(configuredChannel, channel);
  const widthDiffers = different(configuredWidth?.match(/\d+$/)?.[0], width.match(/^\d+/)?.[0]);
  const rows: [string, string | undefined][] = [
    [t('配置信道', 'Configured channel'), configuredChannelLabel], [t('实际信道', 'Actual channel'), channel],
    [t('配置带宽', 'Configured channel width'), configuredWidth], [t('实际带宽', 'Actual channel width'), width],
    [t('连入设备', 'Connected devices'), clients], [t('安全模式', 'Security mode'), configured[`encryption_${band}`]],
  ];
  return <>
    <div className="detail-stats">
      {rows.map(([label, value]) => <Stat key={label} label={label} value={value || '—'} />)}
    </div>
    <p className="small muted">{t('固件无线标准', 'Firmware wireless standards')} {standards || hwmode || t('未报告', 'Not reported')}</p>
    {(channelDiffers || widthDiffers) && <p className="hint-box">{t('实际信道或带宽与配置值不同。', 'The actual channel or channel width differs from the configured value.')}</p>}
  </>;
}

function BandCard({ observed, band, editor, copy }: {
  observed: WifiSnapshot['bands'][number]; band: WifiBand; editor: Editor; copy: () => void;
}) {
  const { t } = useLocale();
  const configured = editor.observed.configured;
  const channelEdit = editor.draft[`channel_${band}`];
  const selected = channelEdit?.kind === 'value' ? channelEdit.value : configured[`channel_${band}`];
  return <Card title={bandName(band)}>
    <Runtime observed={observed} configured={configured} />
    <ToggleField editor={editor} name={radioKey(band)} inverted />
    <Field editor={editor} name={`ssid_${band}`} />
    <Field editor={editor} name={passwordKey(band)} />
    <SelectField editor={editor} name={`channel_${band}`} options={channels[band].map((value) => ({
      value, label: value === 'auto' ? t('自动', 'Auto') : band === '5g' && dfsChannels.has(value) ? t(`${value}（DFS）`, `${value} (DFS)`) : value,
    }))} />
    {band === '5g' && selected && dfsChannels.has(selected) &&
      <p className="hint-box">{t('DFS 信道启用前可能需要等待雷达检测。检测到雷达时，设备可能自动切换信道。', 'A DFS channel may require a radar check before it becomes active. If radar is detected, the device may switch channels automatically.')}</p>}
    <SelectField editor={editor} name={`htmode_${band}`} options={observed.bandwidth.map((value) => ({ value, label: value }))} />
    <Field editor={editor} name={`txpower_${band}`} />
    <ToggleField editor={editor} name={`hidden_${band}`} />
    <Button className="subtle-button" variant="outline" type="button" disabled={editor.disabled || !configured[`ssid_${band}`]} onClick={copy}>
      {t(`复制 ${bandName(band)} 到另一频段草稿`, `Copy to ${bandName(band === '2g' ? '5g' : '2g')} draft`)}
    </Button>
  </Card>;
}

function DraftCard({ wifi, observed, disabled }: { wifi: ReturnType<typeof useWifi>; observed: WifiSnapshot; disabled: boolean }) {
  const { t } = useLocale();
  const { draft, clearDraft, credentialConflict, review, setReview, notice, stale, uncertain, changes, submit, rebase } = wifi;
  const working = notice?.kind === 'working';
  const conflicts = changes.filter(({ key, entry }) => entry.before !== observed.configured[key]);
  const conflict = conflicts.length > 0;
  const validation = validateWifiDraft(observed, draft, t);
  const requiresReview = conflict || uncertain || credentialConflict;
  if (review) return <Card title={t('配置草稿', 'Settings draft')}>
    <SettingsList title={t('待提交设置', 'Settings to submit')} changes={changes.map(({ key, entry }) => ({ key, text: settingText(key, entry, t) }))} />
    <p className="hint-box">{t('应用设置可能断开当前热点。确认可通过 USB 或备用网络管理设备后再提交。', 'Applying settings may disconnect the current hotspot. Confirm you can manage the device over USB or a backup network before submitting.')}</p>
    <div className="detail-actions">
      <Button className="primary" type="button" onClick={() => void submit()}>{t('确认提交', 'Confirm submission')}</Button>
      <Button className="subtle-button" variant="outline" type="button" onClick={() => setReview(false)}>{t('继续编辑', 'Keep editing')}</Button>
    </div>
  </Card>;

  return <Card title={t('配置草稿', 'Settings draft')}>
    <p className="small muted">{t('复制包含可用的网络名称、密码、安全模式和隐藏状态。信道、带宽和功率按频段设置。', 'Copying includes the available network name, password, security mode, and visibility. Channel, width, and power are set per band.')}</p>
    {credentialConflict && <p className="hint-box error" role="alert">{t('现有密码已变化或无法核实。确认要使用最新读数后，请再次审阅草稿。', 'The current password changed or could not be verified. Confirm that you want to use the latest reading, then review your draft again.')}</p>}
    {conflict && <p className="hint-box error" role="alert">{t('设备设置与编辑时不同，请核对最新读数。', 'The device settings changed while you were editing. Check the latest reading.')}</p>}
    {(conflict || uncertain) && !stale && <SettingsList title={t('最新设备配置', 'Latest device settings')} changes={(uncertain ? changes : conflicts).map(({ key }) => ({
      key, text: configuredText(key, observed.configured[key], t),
    }))} />}
    {validation && <p className="hint-box error" role="alert">{validation}</p>}
    {requiresReview && !stale && !working &&
      <Button className="subtle-button" variant="outline" type="button" onClick={rebase}>{t('基于最新读数保留草稿', 'Keep draft using latest reading')}</Button>}
    <div className="detail-actions">
      <Button className="primary" type="button" disabled={disabled || conflict || credentialConflict || !!validation || !changes.length}
        onClick={() => setReview(true)}>{t('审阅 Wi-Fi 更改', 'Review Wi-Fi changes')}</Button>
      <Button className="subtle-button" variant="outline" type="button" disabled={working || uncertain || !changes.length}
        onClick={clearDraft}>{t('清空草稿', 'Clear draft')}</Button>
    </div>
  </Card>;
}

function configuredText(key: WifiKey, configured: string | undefined, t: Translate) {
  if (configured === undefined) return t('未报告', 'Not reported');
  return isPassword(key) ? t('已设置', 'Set') : settingText(key, { kind: 'value', value: configured }, t);
}

function SettingsList({ title, changes }: { title: string; changes: { key: WifiKey; text: string }[] }) {
  const { t } = useLocale();
  return <dl className="definition-list" aria-label={title}>
    {changes.map(({ key, text }) => <div key={key}>
      <dt>{key.endsWith('_2g') ? '2.4 GHz ' : key.endsWith('_5g') ? '5 GHz ' : ''}{fieldLabel(key, t)}</dt>
      <dd className="break-value">{text}</dd>
    </div>)}
  </dl>;
}

export function Wifi({ demo, clients, address }: { demo: boolean; clients: ClientInfo[]; address: string }) {
  const { locale, t } = useLocale();
  const wifi = useWifi(demo);
  const { reading, draft, setDraft, review, notice, stale, uncertain, refresh } = wifi;
  const observed = reading?.snapshot;
  const panel = openUiPanelUrl(address);
  const working = notice?.kind === 'working';
  const disabled = working || stale || review || uncertain;
  const editor = observed && {
    observed, draft, disabled,
    change: (key: WifiKey, value: string) => setDraft((previous) => updateDraft(previous, observed, key, { kind: 'value', value })),
  };

  return <div className="screen wifi-screen">
    <PageHeader title={t('Wi-Fi 管理', 'Wi-Fi management')} back="management" action={!demo &&
      <Button className="subtle-button" variant="outline" type="button" disabled={working} onClick={() => void refresh()}>{t('重新读取', 'Read again')}</Button>} />
    {demo && <Limitation label={t('演示模式', 'Demo mode')}>{t('连接设备后可查看和编辑热点设置。', 'Connect to a device to view and edit hotspot settings.')}</Limitation>}
    {!demo && !reading && !notice && <p className="hint-box" role="status">{t('正在读取热点设置…', 'Reading hotspot settings…')}</p>}
    {notice && <p className={`hint-box ${notice.kind === 'error' ? 'error' : ''}`} role={notice.kind === 'error' ? 'alert' : 'status'}>{t(...notice.text)}</p>}
    {reading && <p className="muted small">{stale ? t('旧读数', 'Stale reading') : t('设备读数', 'Device reading')} · {formatClock(reading.time, locale)}</p>}
    {editor && <>
      <Card title={t('热点', 'Hotspot')}>
        <ToggleField editor={editor} name="wifi_onoff" />
        {observed.master === '0' && <p className="hint-box">{t('总开关已关闭，各频段配置仍保留。', 'The master switch is off. The settings for each band are saved.')}</p>}
        <p className="small muted">{t('Wi-Fi 6（只读）', 'Wi-Fi 6 (read-only)')} · {observed.wifi6 === '1' ? t('开启', 'On') : observed.wifi6 === '0' ? t('关闭', 'Off') : t('设备未报告', 'Not reported')}</p>
        <p className="small muted">{t('监管域', 'Regulatory domain')} · {observed.country || t('设备未报告', 'Not reported')}{t('。可用信道由固件和监管域决定。', '. Available channels depend on the firmware and regulatory domain.')}</p>
      </Card>
      {observed.bands.map((band) => <BandCard key={band.band} band={band.band} observed={band} editor={editor}
        copy={() => setDraft((previous) => copyWifiBand(observed, previous, band.band))} />)}
      <DraftCard wifi={wifi} observed={observed} disabled={disabled} />
    </>}
    <Card className="list-card">
      {panel ? <a className="list-row page-link" href={panel} target="_blank" rel="noreferrer">
        <Router size={18} /><div><strong>{t('OpenUI 设备后台', 'OpenUI device management')}</strong><span className="muted small">{t('通过备用连接打开', 'Open over a backup connection')} · {panel}</span></div><ExternalLink size={16} />
      </a> : <PageLink to="backend" title={t('设备后台', 'Device management')} subtitle={t('查看此连接的管理入口', 'View the management address for this connection')} icon={<Router size={18} />} />}
      <PageLink to="clients" title={t('连入设备', 'Connected devices')} subtitle={t(`${clients.length} 台设备`, `${clients.length} ${clients.length === 1 ? 'device' : 'devices'}`)} icon={<Users size={18} />} />
    </Card>
  </div>;
}
