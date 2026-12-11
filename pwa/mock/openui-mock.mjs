// Minimal OpenUI-compatible mock for local UI verification.
import http from 'node:http';

const port = Number(process.env.MOCK_PORT || 9091);
const device = process.env.MOCK_DEVICE || 'U60-Pro';
const sessions = new Set();
let nextSession = 0;
const t0 = Date.now();

const dashboard = () => ({
  ok: true,
  data: {
    device: { hostname: device, uptime_secs: Math.floor((Date.now() - t0) / 1000) + 259200, kernel: '5.15.170', load_avg: [0.42, 0.38, 0.31] },
    battery: { percent: 76, charging: true, temperature_c: 38.4, voltage_mv: 4012 },
    cpu: { usage: 18 },
    memory: { total: 1590000, available: 812000 },
    speed: { rx_bps: 9_340_000, tx_bps: 1_180_000 },
    data_usage: { rx_bytes: 1.31 * 1024 ** 3, tx_bytes: 0.42 * 1024 ** 3, day: { rx_bytes: 9 * 1024 ** 2, tx_bytes: 4 * 1024 ** 2 }, limit_bytes: 50 * 1024 ** 3, reset_day: 1 },
    signal: { rsrp: -81, rsrq: -12, sinr: 22.4, band: 'n41', network_type: '5G SA', operator: device === 'U60-Pro' ? '中国移动' : device, pci: 513 },
    thermal: { cpu: 54.2, modem: 57.1, battery: 38 },
    sources: { signal: { age_ms: 1200 }, thermal: { age_ms: 900 } },
    charge_control_error: null,
  },
});

const json = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
};

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  res.setHeader('access-control-allow-origin', '*');
  res.setHeader('access-control-allow-methods', 'GET, POST, OPTIONS');
  res.setHeader('access-control-allow-headers', 'Authorization, Content-Type');
  if (req.method === 'OPTIONS') return res.writeHead(204).end();

  if (req.method === 'GET' && url.pathname === '/api/public/dashboard') {
    const { battery, speed, signal, thermal, data_usage, sources } = dashboard().data;
    const { rx_bytes, tx_bytes, day } = data_usage;
    return json(res, 200, { ok: true, data: {
      battery, speed, signal, thermal_all: thermal, sources,
      data_usage: { day, month: { rx_bytes, tx_bytes } },
      auth_mode: 'openui',
    } });
  }
  if (req.method === 'POST' && url.pathname === '/api/auth/login') {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const body = JSON.parse(raw || '{}');
      if (body.password !== 'demo') return json(res, 401, { ok: false, error: 'invalid credentials' });
      const token = `mock-token-${++nextSession}-${port}`;
      sessions.add(`Bearer ${token}`);
      json(res, 200, { ok: true, data: { token } });
    });
    return;
  }
  if (!sessions.has(req.headers.authorization)) return json(res, 401, { ok: false, error: 'unauthorized' });

  if (url.pathname === '/api/dashboard') return json(res, 200, dashboard());
  if (url.pathname === '/api/device/thermal/all') return json(res, 200, { ok: true, data: { cpu: 54.2, modem: 57.1, battery: 38 } });
  if (url.pathname === '/api/network/clients')
    return json(res, 200, {
      ok: true,
      data: {
        clients: [
          { hostname: 'Demo laptop', ip: '192.0.2.29', mac: '02:00:00:00:00:29', band: '5G', rssi: -42 },
          { hostname: 'Demo phone', ip: '192.0.2.153', mac: '02:00:00:00:00:53', band: '5G', rssi: -55 },
        ],
      },
    });
  if (url.pathname === '/api/wifi/status') return json(res, 200, {
    ok: true,
    data: { wifi_onoff: '1', ssid_2g: 'MiFiPanel-Test', ssid_5g: 'MiFiPanel-Test-5G', actual_channel_2g: 6, actual_channel_5g: 36, clients_2g: 1, clients_5g: 1 },
  });
  if (url.pathname === '/api/sms/list') return json(res, 200, {
    ok: true,
    data: { messages: [{ id: 1, number: '00310030003000300030', content: `${device} 测试短信：验证码为 482193。`, tag: 1 }] },
  });
  return json(res, 404, { ok: false, error: 'not found' });
}).listen(port, '127.0.0.1', () => console.log(`mock OpenUI ${device} on http://127.0.0.1:${port}`));
