import { LocalizedError } from './locale';
export { localizeError } from './locale';
import { cellularRequest, isRecord, readCapabilities, type CellularAction } from './cellular/cellular';
import type { ChargeUpdate } from './charge/chargeControl';
import type { WifiSettings } from './wifi';
import { backendFor, defaultDeviceAddress, type Backend } from './profiles';

const TOKEN_KEY = 'mifipanel.session:';
const ADDRESS_KEY = 'mifipanel.address';
const INVALIDATION_KEY = 'mifipanel.device-invalidation';
// This marker survives a reload without storing a tab-only token.
const LOCAL_SESSION_KEY = 'mifipanel.tab-session:';
const tabTokens = new Map<string, string>();

// Earlier versions persisted every token without a remember decision.
for (const key of Object.keys(localStorage)) {
  if (key === 'mifipanel.token' || key.startsWith('mifipanel.token:')) localStorage.removeItem(key);
}

let activeAddress = (localStorage.getItem(ADDRESS_KEY) ?? defaultDeviceAddress()) || null;
let activeScope = new AbortController();
const sessionListeners = new Set<(message: LocalizedError | null) => void>();

type DeviceInvalidation = { address: string; deselect: boolean };

export class ApiError extends LocalizedError {
  constructor(chinese: string, english: string, readonly status = 0) {
    super(chinese, english);
  }
}

function sessionKey(address: string, backend: Backend) {
  return backend === 'openui' ? address : `${backend}:${address}`;
}

export function getToken(address = getAddress()): string | null {
  if (address === null) return null;
  const key = sessionKey(address, backendFor(address));
  if (sessionStorage.getItem(LOCAL_SESSION_KEY + key)) return tabTokens.get(key) ?? null;
  return localStorage.getItem(TOKEN_KEY + key);
}

function clearCurrentToken(address: string) {
  const key = sessionKey(address, backendFor(address));
  if (!sessionStorage.getItem(LOCAL_SESSION_KEY + key)) localStorage.removeItem(TOKEN_KEY + key);
  tabTokens.delete(key);
  sessionStorage.setItem(LOCAL_SESSION_KEY + key, '1');
}

export function getAddress(): string | null {
  return activeAddress;
}

export function renewScope(message: LocalizedError | null = null) {
  activeScope.abort();
  activeScope = new AbortController();
  for (const listener of sessionListeners) listener(message);
}

export function onSessionChange(listener: (message: LocalizedError | null) => void) {
  sessionListeners.add(listener);
  return () => { sessionListeners.delete(listener); };
}

window.addEventListener('storage', (event) => {
  if (event.storageArea !== localStorage) return;
  if (event.key === INVALIDATION_KEY && event.newValue !== null) {
    let message: unknown;
    try {
      message = JSON.parse(event.newValue);
    } catch {
      return;
    }
    if (isRecord(message) && typeof message.address === 'string' && typeof message.deselect === 'boolean') {
      invalidateTab({ address: message.address, deselect: message.deselect });
    }
  } else if (activeAddress !== null) {
    const key = sessionKey(activeAddress, backendFor(activeAddress));
    if (event.key === TOKEN_KEY + key && !sessionStorage.getItem(LOCAL_SESSION_KEY + key)) renewScope();
  }
});

export function setAddress(address: string | null) {
  localStorage.setItem(ADDRESS_KEY, address ?? '');
  activeAddress = address;
  renewScope();
}

export function parseAddress(value: string): string {
  const address = value.trim().replace(/\/+$/, '');
  if (address === '/api' || address === '/datad') return address;
  const url = URL.canParse(address) ? new URL(address) : null;
  if (!url || !['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new ApiError('请输入 /api、/datad 或完整的 HTTP(S) API 地址', 'Enter /api, /datad, or a full HTTP(S) API address');
  }
  // A fully qualified spelling of the current route uses the same session key.
  if (url.origin === location.origin && (url.pathname === '/api' || url.pathname === '/datad')) return url.pathname;
  return url.href.replace(/\/+$/, '');
}

async function request<T>(
  path: string,
  init: RequestInit = {},
  access: 'public' | 'login' | 'private' = 'private',
  options: { requireAcknowledgement?: boolean; publicAddress?: string } = {},
): Promise<T> {
  const address = options.publicAddress ?? getAddress();
  if (address === null) throw new ApiError('请选择设备', 'Select a device');
  const backend = backendFor(address);
  const method = init.method ?? 'GET';
  const datadRoute = method === 'GET' && path === '/state' || method === 'POST' && access === 'login' && path === '/auth/login';
  if ((backend === 'datad' && !datadRoute) || (backend === 'openui-login' && access === 'private' && method !== 'GET')) {
    throw new ApiError('当前后端只提供状态读取', 'This backend provides read-only status', 403);
  }
  const scope = activeScope.signal;
  const signal = init.signal ? AbortSignal.any([scope, init.signal]) : scope;
  const token = access === 'private' ? getToken(address) : null;
  if (access === 'private' && !token) throw new ApiError('请先登录设备', 'Sign in to the device first', 401);
  const headers = new Headers(init.headers);
  if (init.body) headers.set('content-type', 'application/json');
  if (token) headers.set('authorization', `Bearer ${token}`);

  let res: Response;
  try {
    res = await fetch(`${address}${path}`, {
      ...init, headers, signal, credentials: 'omit', cache: 'no-store', redirect: 'error',
    });
  } catch {
    signal.throwIfAborted();
    throw new ApiError('连不上设备，请检查地址和网络', 'Could not reach the device. Check the address and network.');
  }

  signal.throwIfAborted();
  if (access === 'private' && (backendFor(address) !== backend || getToken(address) !== token)) throw new DOMException('会话已更改', 'AbortError');
  if (res.status === 401) {
    if (access === 'login') throw new ApiError('密码错误或设备拒绝登录', 'Incorrect password, or the device refused sign-in', 401);
    if (access === 'private' && token && getToken(address) === token) {
      clearCurrentToken(address);
      renewScope(new LocalizedError('登录已过期，请重新登录', 'Your device session expired. Sign in again.'));
    }
    throw new ApiError('设备拒绝访问', 'The device denied access', 401);
  }

  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    /* empty body */
  }
  signal.throwIfAborted();

  if (access === 'private' && (backendFor(address) !== backend || getToken(address) !== token)) throw new DOMException('会话已更改', 'AbortError');
  const envelope = isRecord(body) ? body : null;
  if (!res.ok || envelope?.ok === false) {
    const detail = typeof envelope?.error === 'string' ? envelope.error : '';
    throw new ApiError(detail || `请求失败 (${res.status})`, detail || `Request failed (${res.status})`, res.status);
  }
  if (options.requireAcknowledgement && envelope?.ok !== true) throw new ApiError('未收到设备回执', 'The device did not acknowledge the request');
  return (envelope?.data ?? body) as T;
}

export async function login(password: string, remember: boolean, signal: AbortSignal, username = 'admin'): Promise<void> {
  const address = getAddress();
  if (address === null) throw new ApiError('请选择设备', 'Select a device');
  const scope = activeScope.signal;
  const backend = backendFor(address);
  const credentials = backend === 'datad'
    ? { headers: { authorization: `Basic ${btoa(Array.from(new TextEncoder().encode(`${username}:${password}`), (byte) => String.fromCharCode(byte)).join(''))}` } }
    : { body: JSON.stringify({ password }) };
  const data = await request<unknown>('/auth/login', { method: 'POST', ...credentials, signal }, 'login');
  signal.throwIfAborted();
  scope.throwIfAborted();
  if (backendFor(address) !== backend) throw new DOMException('设备配置已更改', 'AbortError');
  const token = isRecord(data) ? data[backend === 'datad' ? 'access_token' : 'token'] : undefined;
  if (typeof token !== 'string' || !token) throw new ApiError('登录响应缺少 token', 'The sign-in response did not include a session token');
  const key = sessionKey(address, backend);
  if (remember) {
    localStorage.setItem(TOKEN_KEY + key, token);
    tabTokens.delete(key);
    sessionStorage.removeItem(LOCAL_SESSION_KEY + key);
  } else {
    tabTokens.set(key, token);
    sessionStorage.setItem(LOCAL_SESSION_KEY + key, '1');
  }
  renewScope();
}

export function logout() {
  const address = getAddress();
  if (address !== null) clearCurrentToken(address);
  renewScope();
}

function invalidateTab({ address, deselect }: DeviceInvalidation) {
  for (const backend of ['openui', 'openui-login', 'datad'] as const) {
    const key = sessionKey(address, backend);
    tabTokens.delete(key);
    sessionStorage.removeItem(LOCAL_SESSION_KEY + key);
  }
  if (activeAddress === address) {
    if (deselect) activeAddress = null;
    renewScope();
  }
}

export function forgetDeviceLogin(message: DeviceInvalidation) {
  const { address, deselect } = message;
  const savedAddress = localStorage.getItem(ADDRESS_KEY);
  if (deselect && (savedAddress === address || (savedAddress === null && activeAddress === address))) {
    localStorage.setItem(ADDRESS_KEY, '');
  }
  for (const backend of ['openui', 'openui-login', 'datad'] as const) {
    localStorage.removeItem(TOKEN_KEY + sessionKey(address, backend));
  }
  invalidateTab(message);
  localStorage.setItem(INVALIDATION_KEY, JSON.stringify(message));
  localStorage.removeItem(INVALIDATION_KEY);
}

export const api = {
  datadState: (signal: AbortSignal) => request<unknown>('/state', { signal }),
  publicDashboard: (signal: AbortSignal, address?: string) =>
    request<Record<string, unknown>>('/public/dashboard', { signal }, 'public', { publicAddress: address }),
  async dashboard(signal: AbortSignal) {
    const data = await request<unknown>('/dashboard', { signal });
    const device = isRecord(data) && data.device;
    if (!isRecord(device) || typeof device.hostname !== 'string'
      || typeof device.uptime_secs !== 'number' || !Number.isSafeInteger(device.uptime_secs) || device.uptime_secs < 0) {
      throw new ApiError('设备状态接口未返回有效读数', 'The device status endpoint returned no valid readings');
    }
    return data;
  },
  charger: (signal: AbortSignal) => request<unknown>('/device/charger', { signal }),
  chargeControl: (signal: AbortSignal) => request<unknown>('/device/charge-control', { signal }),
  updateChargeControl: (update: ChargeUpdate, signal: AbortSignal) =>
    request<unknown>('/device/charge-control', { method: 'PUT', body: JSON.stringify(update), signal }),
  batteryDetail: (signal: AbortSignal) => request<Record<string, unknown>>('/device/battery/detail', { signal }),
  thermal: (signal: AbortSignal) => request<Record<string, unknown>>('/device/thermal/all', { signal }),
  clients: (signal: AbortSignal) => request<unknown>('/network/clients', { signal }),
  wifi: (signal: AbortSignal) => request<Record<string, unknown>>('/wifi/status', { signal }),
  wifiSet: (settings: WifiSettings, signal: AbortSignal) =>
    request<unknown>('/wifi/settings', { method: 'PUT', body: JSON.stringify(settings), signal }),
  sms: (signal: AbortSignal) =>
    request<unknown>('/sms/list', {
      method: 'POST',
      body: JSON.stringify({ page: 0, per_page: 500 }),
      signal,
    }),
  power: (action: 'reboot' | 'shutdown', signal: AbortSignal) =>
    request<unknown>(`/device/${action}`, {
      method: 'POST', headers: { 'X-Confirm': 'true' }, body: '{}', signal,
    }, 'private', { requireAcknowledgement: true }),
  cellularCapabilities: (signal: AbortSignal) => request<unknown>('/modem/capabilities', { signal }).then(readCapabilities),
  updateCellular: (action: CellularAction, signal: AbortSignal) => {
    const { path, method, payload } = cellularRequest(action);
    return request<unknown>(path, { method, body: JSON.stringify(payload), signal });
  },
};
