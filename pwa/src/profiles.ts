import { LocalizedError, translate, type Locale } from './locale';

export type Backend = 'openui' | 'openui-login' | 'datad';

export function parseBackend(value: unknown): Backend {
  return value === 'openui-login' || value === 'datad' ? value : 'openui';
}

const PROFILE_KEY = 'mifipanel.profiles';
const visibleCharacter = /[^\p{White_Space}\p{Default_Ignorable_Code_Point}\p{Cc}\p{Cf}\p{Cs}\p{M}]/u;
const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : undefined;

type AvatarCharacter = string & { readonly __brand: 'AvatarCharacter' };

export interface DeviceProfile {
  name?: string;
  address: string;
  id?: string;
  avatar?: AvatarCharacter;
  backend?: Backend;
}

export interface ListedDevice {
  address: string;
  name: string;
  customName?: string;
  id?: string;
  avatar?: AvatarCharacter;
  backend: Backend;
  stored: boolean;
}

export function graphemes(value: string): string[] {
  return segmenter ? Array.from(segmenter.segment(value), ({ segment }) => segment) : Array.from(value);
}

function isAvatarCharacter(value: string): value is AvatarCharacter {
  return visibleCharacter.test(value) && graphemes(value).length === 1;
}

export function parseAvatarCharacter(input: unknown): AvatarCharacter | undefined {
  if (typeof input !== 'string') return undefined;
  const value = input.trim();
  return isAvatarCharacter(value) ? value : undefined;
}

export function deviceAvatarCharacter(profile?: Pick<ListedDevice, 'name' | 'avatar'>): string | undefined {
  if (!profile) return undefined;
  return profile.avatar ?? graphemes(profile.name.trim()).find((part) => visibleCharacter.test(part));
}

function storedProfiles(): DeviceProfile[] {
  let stored: unknown;
  try {
    stored = JSON.parse(localStorage.getItem(PROFILE_KEY) ?? '[]');
  } catch {
    stored = [];
  }
  return Array.isArray(stored) ? stored.filter((item): item is Omit<DeviceProfile, 'avatar'> & { avatar?: unknown } =>
    item && typeof item.address === 'string' && (item.name === undefined || typeof item.name === 'string')
      && (item.id === undefined || typeof item.id === 'string'),
  ).map((item) => ({ ...item, avatar: parseAvatarCharacter(item.avatar) })) : [];
}

function includeActiveProfile(profiles: DeviceProfile[], address: string | null): boolean {
  if (address === null || profiles.some((profile) => profile.address === address)) return false;
  if (address === '/api') profiles.unshift({ address });
  else profiles.push({ address });
  return true;
}

export function backendFor(address: string | null): Backend {
  return parseBackend(storedProfiles().find((profile) => profile.address === address)?.backend);
}

export function defaultDeviceAddress(): string {
  return storedProfiles()[0]?.address ?? '/api';
}

function profileName({ address, name }: DeviceProfile, activeAddress: string | null, hostname: string | undefined, locale: Locale): string {
  if (name) return name;
  if (address === activeAddress) return hostname || translate(locale, '当前设备', 'Current device');
  return address === '/api' ? translate(locale, '默认连接', 'Default connection') : address;
}

export function readProfiles(activeAddress: string | null, hostname?: string, locale: Locale = 'zh-CN'): ListedDevice[] {
  const profiles = storedProfiles();
  const implicitActive = includeActiveProfile(profiles, activeAddress);
  return profiles.map((profile) => ({
    name: profileName(profile, activeAddress, hostname, locale),
    customName: profile.name,
    address: profile.address,
    id: profile.id,
    avatar: profile.avatar,
    backend: parseBackend(profile.backend),
    stored: !implicitActive || profile.address !== activeAddress,
  }));
}

export function matchesDeviceProfile(profile: ListedDevice, source: ListedDevice): boolean {
  return profile.address === source.address && profile.id === source.id && profile.backend === source.backend && (profile.stored || !source.stored);
}

export function onProfilesChange(listener: () => void) {
  function handleStorage(event: StorageEvent) {
    if (event.storageArea === localStorage && (event.key === PROFILE_KEY || event.key === null)) listener();
  }
  window.addEventListener('storage', handleStorage);
  return () => window.removeEventListener('storage', handleStorage);
}

function assertUnchangedProfile(profiles: DeviceProfile[], source: ListedDevice, activeAddress: string | null) {
  const stored = profiles.find(({ address }) => address === source.address);
  const unchanged = stored ? stored.id === source.id && stored.name === source.customName
    && stored.avatar === source.avatar && parseBackend(stored.backend) === source.backend
    : !source.stored && source.address === activeAddress;
  if (!unchanged) throw new LocalizedError('该设备已移除或更改，请关闭后重新操作。', 'This device was removed or changed. Close this dialog and try again.');
}

export function saveProfile(profile: DeviceProfile, { activeAddress, hostname, source }: {
  activeAddress: string | null;
  hostname?: string;
  source?: ListedDevice;
}) {
  const profiles = storedProfiles();
  if (source) assertUnchangedProfile(profiles, source, activeAddress);
  includeActiveProfile(profiles, activeAddress);
  const duplicate = profiles.find(({ address }) => address === profile.address && address !== source?.address);
  if (duplicate) throw new LocalizedError(
    `该地址已用于「${profileName(duplicate, activeAddress, hostname, 'zh-CN')}」。`,
    `This address is already used by “${profileName(duplicate, activeAddress, hostname, 'en')}”.`,
  );

  const previous = profiles.findIndex(({ address }) => address === source?.address);
  const saved = { ...profile, id: source ? source.id : crypto.getRandomValues(new Uint32Array(4)).join('-') };
  if (previous === -1) profiles.push(saved);
  else profiles[previous] = saved;
  localStorage.setItem(PROFILE_KEY, JSON.stringify(profiles));
}

export function rememberProfile(address: string) {
  const profiles = storedProfiles();
  if (includeActiveProfile(profiles, address)) localStorage.setItem(PROFILE_KEY, JSON.stringify(profiles));
}

export function removeProfile(source: ListedDevice, activeAddress: string | null) {
  const profiles = storedProfiles();
  assertUnchangedProfile(profiles, source, activeAddress);
  localStorage.setItem(PROFILE_KEY, JSON.stringify(profiles.filter((profile) => profile.address !== source.address)));
}

export function openUiPanelUrl(address: string): string | null {
  if (address === '/api') return 'http://192.168.0.1:8080/';
  if (!URL.canParse(address)) return null;
  const url = new URL(address);
  if (url.port !== '9090' || !['http:', 'https:'].includes(url.protocol)) return null;
  url.port = '8080';
  url.pathname = '/';
  return url.href;
}
