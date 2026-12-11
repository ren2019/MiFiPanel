import type { Translate } from './locale';

export type WifiBand = '2g' | '5g';
export const wifiBands: WifiBand[] = ['2g', '5g'];

export type WifiKey =
  | 'wifi_onoff' | 'radio2_disabled' | 'radio5_disabled'
  | `${'ssid' | 'key' | 'encryption' | 'channel' | 'htmode' | 'txpower' | 'hidden'}_${WifiBand}`;
export type WifiSettings = Partial<Record<WifiKey, string>>;
export type Password = `key_${WifiBand}`;
type DraftValue = { kind: 'value'; value: string } | { kind: 'copy-password'; source: WifiBand };
export type WifiDraft = Partial<Record<WifiKey, DraftValue & { before: string }>>;

export const bandName = (band: WifiBand) => band === '2g' ? '2.4 GHz' : '5 GHz';
export const radioKey = (band: WifiBand) => band === '2g' ? 'radio2_disabled' : 'radio5_disabled';
export const passwordKey = (band: WifiBand): Password => `key_${band}`;
export const isPassword = (key: WifiKey): key is Password => key === 'key_2g' || key === 'key_5g';
export const dfsChannels = new Set(['52', '56', '60', '64', '100', '104', '108', '112', '116', '120', '124', '128', '132', '136', '140', '144']);
export const channels = {
  '2g': ['auto', ...Array.from({ length: 13 }, (_, i) => String(i + 1))],
  '5g': ['auto', '36', '40', '44', '48', ...dfsChannels, '149', '153', '157', '161', '165'],
};
const securityModes = ['none', 'psk2', 'psk2+ccmp', 'psk2+aes', 'psk3', 'psk3-mixed', 'sae', 'sae-mixed'];
const maskedPassword = '••••••••';

export function fieldLabel(key: WifiKey, t: Translate = (zh) => zh) {
  if (key === 'wifi_onoff') return t('Wi-Fi 总开关', 'Wi-Fi master switch');
  if (key === 'radio2_disabled') return t('2.4 GHz 频段开关', '2.4 GHz band switch');
  if (key === 'radio5_disabled') return t('5 GHz 频段开关', '5 GHz band switch');
  const labels = { ssid: t('网络名称', 'Network name'), key: t('密码', 'Password'), encryption: t('安全模式', 'Security mode'), channel: t('信道', 'Channel'), htmode: t('带宽', 'Channel width'), txpower: t('发射功率', 'Transmit power'), hidden: t('隐藏网络', 'Hide network') };
  return Object.entries(labels).find(([name]) => key.startsWith(name + '_'))?.[1] ?? '';
}

export function settingText(key: WifiKey, value: DraftValue, t: Translate = (zh) => zh) {
  if (isPassword(key) || value.kind === 'copy-password') return maskedPassword;
  const text = value.value;
  if (key === 'wifi_onoff') return text === '1' ? t('开启', 'On') : t('关闭', 'Off');
  if (key === 'radio2_disabled' || key === 'radio5_disabled') return text === '0' ? t('开启', 'On') : t('关闭', 'Off');
  if (key.startsWith('hidden_')) return text === '1' ? t('隐藏', 'Hidden') : t('广播', 'Broadcast');
  if (key.startsWith('channel_') && text === 'auto') return t('自动', 'Auto');
  return key.startsWith('txpower_') ? `${text}%` : text;
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? Object.fromEntries(Object.entries(value)) : {};
}

function text(value: unknown): string {
  if (typeof value === 'string') return value;
  return typeof value === 'number' && Number.isFinite(value) ? String(value) : '';
}

function switchValue(value: unknown): string {
  const valueText = text(value);
  return ['0', '1'].includes(valueText) ? valueText : '';
}

function bandwidthOptions(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((mode): mode is string => typeof mode === 'string' && /^(?:EHT|HE|VHT|HT)(?:20|40|80|160)$/.test(mode)))];
}

export function parseWifiStatus(raw: unknown) {
  const data = record(raw);
  const configured: WifiSettings = {};
  const passwords: Partial<Record<Password, string>> = {};
  const master = switchValue(data.wifi_onoff);
  if (data.wifi_onoff_supported === true && master) configured.wifi_onoff = master;
  const bands = wifiBands.map((band) => {
    const radio = radioKey(band);
    const radioValue = switchValue(data[radio]);
    if (radioValue) configured[radio] = radioValue;
    for (const field of ['ssid', 'encryption', 'channel', 'htmode', 'txpower', 'hidden'] as const) {
      const key: WifiKey = `${field}_${band}`;
      const value = field === 'hidden' ? switchValue(data[key]) : text(data[key]);
      if (value.trim()) configured[key] = field === 'channel' && value === '0' ? 'auto' : value;
    }
    const password = passwordKey(band);
    const existing = text(data[password]);
    // An empty key can mean either an open network or a missing UCI option.
    if (existing && existing !== maskedPassword) passwords[password] = existing;
    if (data[`has_${password}`] === true || existing) configured[password] = '已设置';
    return {
      band,
      bandwidth: bandwidthOptions(data[`bandwidth_options_${band}`]),
      hwmode: text(data[`hwmode_${band}`]),
      standards: text(data[`supported_standards_${band}`]),
      channel: text(data[`actual_channel_${band}`]),
      width: text(data[`actual_bw_${band}`]),
      clients: text(data[`clients_${band}`]),
    };
  });
  if (!Object.keys(configured).length && !bands.some(({ channel, width }) => channel || width)) {
    throw new Error('设备未返回可识别的 Wi-Fi 读数');
  }
  const wifi6 = data.wifi6_supported === true ? switchValue(data.wifi6_switch) : '';
  return { snapshot: { configured, bands, master, wifi6, country: text(data.country_code) }, passwords };
}

export type WifiSnapshot = ReturnType<typeof parseWifiStatus>['snapshot'];

export function updateDraft(draft: WifiDraft, snapshot: WifiSnapshot, key: WifiKey, value: DraftValue): WifiDraft {
  const before = draft[key]?.before ?? snapshot.configured[key];
  if (before === undefined) return draft;
  const next = { ...draft };
  if (value.kind === 'value' && (isPassword(key) ? !value.value : value.value === before)) delete next[key];
  else next[key] = { ...value, before };
  return next;
}

export function wifiChanges(draft: WifiDraft) {
  const keys: WifiKey[] = ['wifi_onoff'];
  for (const band of wifiBands) keys.push(radioKey(band), `ssid_${band}`, passwordKey(band),
    `encryption_${band}`, `channel_${band}`, `htmode_${band}`, `txpower_${band}`, `hidden_${band}`);
  return keys.flatMap((key) => {
    const entry = draft[key];
    return entry ? [{ key, entry }] : [];
  });
}

export function validateWifiDraft(snapshot: WifiSnapshot, draft: WifiDraft, t: Translate = (zh) => zh) {
  const encoder = new TextEncoder();
  const bandwidth = new Map(snapshot.bands.map((radio) => [radio.band, new Set(radio.bandwidth)]));
  for (const { key, entry } of wifiChanges(draft)) {
    if (snapshot.configured[key] === undefined) return t(`${fieldLabel(key)}在本次读数中不可用。`, `${fieldLabel(key, (_, en) => en)} is unavailable in the current reading.`);
    if (entry.kind === 'copy-password') {
      if (!isPassword(key) || !snapshot.configured[passwordKey(entry.source)]) return t('来源频段的密码不可复制。', 'The password from the source band cannot be copied.');
      continue;
    }
    const value = entry.value;
    const bytes = encoder.encode(value).length;
    const band = key.endsWith('_5g') ? '5g' : '2g';
    if (key.startsWith('ssid_') && (bytes < 1 || bytes > 32 || /[\p{Cc}"';$`\\|<>&]/u.test(value))) {
      return t(`${bandName(band)} 网络名称需为 1–32 字节，且不能包含控制字符或固件禁用的特殊字符。`,
        `The ${bandName(band)} network name must be 1–32 bytes and contain no control characters or special characters blocked by the firmware.`);
    }
    if (isPassword(key) && (value === maskedPassword || /\p{Cc}/u.test(value) || !((bytes >= 8 && bytes <= 63) || /^[a-f0-9]{64}$/i.test(value)))) {
      return t(`${bandName(band)} 密码需为 8–63 字节，或 64 位十六进制字符。`,
        `The ${bandName(band)} password must be 8–63 bytes or 64 hexadecimal characters.`);
    }
    if (key.startsWith('channel_') && !channels[band].includes(value)) return t('信道超出此频段的接口范围。', 'The channel is outside the supported range for this band.');
    if (key.startsWith('htmode_') && !bandwidth.get(band)?.has(value)) return t('带宽选项已变化，请重新选择。', 'Channel width options have changed. Select a width again.');
    if (key.startsWith('txpower_') && (!/^\d+$/.test(value) || +value < 1 || +value > 100)) return t('发射功率需为 1–100 的整数百分比。', 'Transmit power must be a whole percentage from 1 to 100.');
    if (key.startsWith('encryption_') && !securityModes.includes(value)) return t('来源频段的安全模式不受接口支持。', 'The security mode from the source band is unsupported.');
  }
  return '';
}

export function copyWifiBand(snapshot: WifiSnapshot, draft: WifiDraft, source: WifiBand): WifiDraft {
  const target = source === '2g' ? '5g' : '2g';
  let next = draft;
  for (const field of ['ssid', 'hidden', 'encryption'] as const) {
    const sourceKey = `${field}_${source}` as const;
    const sourceDraft = draft[sourceKey];
    const value = sourceDraft?.kind === 'value' ? sourceDraft.value : snapshot.configured[sourceKey];
    if (value !== undefined) next = updateDraft(next, snapshot, `${field}_${target}`, { kind: 'value', value });
  }
  const sourcePassword = passwordKey(source);
  if (snapshot.configured[sourcePassword] && snapshot.configured[passwordKey(target)]) {
    next = updateDraft(next, snapshot, passwordKey(target), draft[sourcePassword] ?? { kind: 'copy-password', source });
  }
  return next;
}

// A new password depends on its destination. Copying the device password also
// depends on the source the user saw when they staged the copy.
export function draftPasswordKeys(draft: WifiDraft): Set<Password> {
  const keys = new Set<Password>();
  for (const { key, entry } of wifiChanges(draft)) {
    if (!isPassword(key)) continue;
    keys.add(key);
    if (entry.kind === 'copy-password') keys.add(passwordKey(entry.source));
  }
  return keys;
}
