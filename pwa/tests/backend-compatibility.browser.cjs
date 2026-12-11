const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_PATH ?? 'playwright');
const origin = process.env.PWA_DEVICES_ORIGIN;

// Minimal fixture derived from zwrt-devui's published tests/ui/sample_state_mu5252.json.
// Identifiers and competing modem readings are synthetic.
const topFlow = {
  device: { api_template: 'MU5252', api_template_supported: 1 },
  system: { hostname: 'TopFlow', uptime: 355542, cpu_usage: 28, mem_total: 1668501504 },
  battery: { online: 1, percent: 95, temp: 38, charging: 2, bat_ua: -785541, bat_uv: 4336356 },
  thermal: { cpu_celsius: 53, modems: [{ id: '5G', celsius: 53, available: true }],
    zones: [{ name: 'cpuss-0', celsius: 54.2 }] },
  modems: [
    { id: '4G1', role: 'external_4g', traffic: { rx_speed: 10000000 } },
    { id: '5G', role: 'integrated_5g', wwan: { status: 'ipv4_connected' },
      traffic: { rx_speed: 0, tx_speed: 125000, rx_bytes: 1156902, tx_bytes: 1316899 },
      net: { type: 'ENDC', band: 'LTE BAND 7', lte_pci: 288, lte_rsrp: -93,
        nr_channel: 628704, nr_pci: 654, nr_rsrp: -74, nr_snr: 25 } },
  ],
  net: { nr_band: 'n78', nr_channel: 628704, nr_pci: 654 },
  traffic: { rx_speed: 99000000, month_rx_bytes: 990000000 },
};

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH });
  try {
    const page = await browser.newPage({ locale: 'zh-CN', serviceWorkers: 'block' });
    page.setDefaultTimeout(8000);
    const unexpected = [];
    const requests = [];
    let datadScenario = 'unsupported';
    page.on('pageerror', (error) => unexpected.push(String(error)));
    await page.route(/\/(?:legacy\/api|datad)\//, async (route) => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      const method = request.method();
      const auth = request.headers().authorization;
      requests.push([method, path]);
      if (method === 'POST' && path === '/legacy/api/auth/login') {
        assert.deepEqual(request.postDataJSON(), { password: 'legacy-demo' });
        return route.fulfill({ json: { ok: true, data: { token: 'legacy-token' } } });
      }
      if (method === 'GET' && path.startsWith('/legacy/api/')) {
        assert.equal(auth, 'Bearer legacy-token');
        if (path === '/legacy/api/dashboard') return route.fulfill({ json: { ok: true, data: {
          device: { hostname: 'legacy', uptime_secs: 100 }, battery: { capacity: 62 },
        } } });
        if (path === '/legacy/api/network/clients') return route.fulfill({ json: { ok: true, data: [] } });
      }
      if (method === 'POST' && path === '/datad/auth/login') {
        assert.equal(auth, 'Basic ' + Buffer.from('admin:topflow-demo').toString('base64'));
        assert.equal(request.postData(), null);
        return route.fulfill({ json: { ok: true, access_token: 'datad-token' } });
      }
      if (method === 'GET' && path === '/datad/state') {
        assert.equal(auth, 'Bearer datad-token');
        if (datadScenario === 'expired') return route.fulfill({ status: 401, json: { ok: false } });
        if (datadScenario === 'unsupported') return route.fulfill({ json: { ...topFlow, device: { api_template: 'MU5250' } } });
        return route.fulfill({ json: topFlow });
      }
      unexpected.push(method + ' ' + path);
      await route.fulfill({ status: 404 });
    });

    const button = (name) => page.getByRole('button', { name, exact: true });
    const text = (value) => page.getByText(value, { exact: true }).first();
    async function addDevice(name, address, backend) {
      await page.goto(origin + '/#/devices');
      await button('添加设备').click();
      await page.getByLabel('API 地址').fill(address);
      await page.getByLabel('设备后端').selectOption(backend);
      await page.getByLabel('设备名称（可选）').fill(name);
      await button('保存设备').click();
      await button('切换到 ' + name).click();
      await page.getByRole('heading', { name: '登录设备' }).waitFor();
    }

    await addDevice('上游热点', origin + '/legacy/api', 'openui-login');
    assert.deepEqual(requests, []);
    await page.getByLabel('OpenUI 密码').fill('legacy-demo');
    await page.getByRole('checkbox', { name: '记住此设备的登录' }).check();
    await button('登录并继续').click();
    await text('设备在线').waitFor();
    await page.locator('.battery-ring').filter({ hasText: '62' }).waitFor();
    await page.getByRole('link', { name: '诊断', exact: true }).click();
    await button('导出 CSV').waitFor();

    await addDevice('TopFlow', '/datad', 'datad');
    assert.ok(requests.every(([, path]) => !path.includes('public/dashboard')));
    await page.getByLabel('原厂管理密码').fill('topflow-demo');
    await page.getByRole('checkbox', { name: '记住此设备的登录' }).check();
    await button('登录并继续').click();
    await page.getByRole('status').filter({ hasText: '未返回受支持的 TopFlow' }).waitFor();
    await text('连接中断').waitFor();
    datadScenario = 'online';
    await page.reload();
    await text('设备在线').waitFor();
    await page.locator('.battery-ring').filter({ hasText: '95' }).waitFor();
    await text('内置基带 · 5G').waitFor();
    await text('内置基带会话下行').waitFor();

    await page.getByRole('link', { name: '设备健康' }).click();
    await page.getByText(/^53(?:\.0)?°C$/).waitFor();
    assert.equal(await page.getByRole('link', { name: '充电控制' }).count(), 0);
    await page.getByRole('link', { name: '诊断', exact: true }).click();
    await button('导出 CSV').click();
    const dialog = page.getByRole('dialog', { name: '导出诊断 CSV' });
    const [download] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: /下载/ }).click()]);
    const csv = await fs.readFile(await download.path(), 'utf8');
    if (process.env.PWA_EVIDENCE_DIR) await fs.writeFile(path.join(process.env.PWA_EVIDENCE_DIR, 'topflow-fixture.csv'), csv);
    assert.match(csv, /link_scope/);
    assert.match(csv, /integrated_5g/);
    assert.match(csv, /"wan-down","[^"]*","[^"]*","0","Mbps","valid"/);
    assert.match(csv, /"wan-up","[^"]*","[^"]*","1","Mbps","valid"/);
    assert.match(csv, /"rsrp","[^"]*","[^"]*","-74","dBm","valid"/);
    assert.match(csv, /"modem-temp","[^"]*","[^"]*","","°C","missing"/);

    for (const pageName of ['wifi', 'bands', 'charge', 'power', 'sms']) {
      await page.goto(origin + '/#/' + pageName);
      await page.getByText(/此连接提供状态和诊断/).waitFor();
    }
    datadScenario = 'expired';
    await page.goto(origin + '/#/status');
    await page.getByRole('heading', { name: '登录设备' }).waitFor();
    await page.getByRole('alert').filter({ hasText: '登录已过期' }).waitFor();
    assert.equal(await page.locator('.battery-ring').count(), 0);
    assert.deepEqual(unexpected, []);
    console.log('Backend compatibility: signed-in upstream, TopFlow read/diagnostics/CSV, read-only routes and session expiry passed.');
  } finally {
    await browser.close();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
