const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_PATH ?? 'playwright');

const origin = process.env.PWA07_ORIGIN ?? 'http://127.0.0.1:15107';
const second = new URL(origin);
second.hostname = 'localhost';
const secondAddress = `${second.origin}/api`;
const wms = (value) => Array.from({ length: value.length }, (_, index) =>
  value.charCodeAt(index).toString(16).padStart(4, '0')).join('');

async function run() {
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH });
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, serviceWorkers: 'block' });
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
    await context.addInitScript((address) => {
      localStorage.setItem('mifipanel.session:/api', 'fixture-a');
      localStorage.setItem(`mifipanel.session:${address}`, 'fixture-b');
    }, secondAddress);
    const page = await context.newPage();
    let reads = 0;
    let mode = 'ready';
    const sent = [];

    await page.route('**/api/**', (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const headers = { 'access-control-allow-origin': origin, 'access-control-allow-headers': 'authorization,content-type',
        'access-control-allow-methods': 'GET,POST,OPTIONS' };
      const fulfill = (data, status = 200) => route.fulfill({ status, headers, json: data });
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
      if (url.pathname === '/api/public/dashboard') {
        return fulfill({ ok: true, data: { auth_mode: 'openui', battery: { capacity: 80 } } });
      }
      if (url.pathname !== '/api/sms/list') {
        if (url.pathname.startsWith('/api/sms/')) sent.push(url.pathname);
        return fulfill({ ok: true, data: {} });
      }
      reads += 1;
      assert.equal(request.method(), 'POST');
      assert.deepEqual(request.postDataJSON(), { page: 0, per_page: 500 });
      assert.equal(request.headers().authorization, url.hostname === 'localhost' ? 'Bearer fixture-b' : 'Bearer fixture-a');
      if (mode === 'expired') return fulfill({ ok: false }, 401);
      if (mode === 'unavailable') return fulfill({ ok: false }, 503);
      const messages = mode === 'empty' ? [] : url.hostname === 'localhost' ? [
        { id: 1, number: '10010', content: '第二台设备' },
      ] : [
        { id: 3, number: wms('10086'), content: wms('订单 123456，验证码为 482193。'), tag: 1 },
        { id: 2, number: '10086', content: '历史账单' },
        { id: 1, number: '10010', content: '普通通知' },
      ];
      return fulfill({ ok: true, data: { messages } });
    });

    await page.goto(`${origin}/#/sms`);
    await page.getByRole('heading', { name: '设备 SIM 短信' }).waitFor();
    await page.getByText('10086', { exact: true }).waitFor();
    assert.equal(reads, 1);
    const query = page.getByRole('textbox', { name: '搜索号码或短信' });
    await query.fill('历史账单');
    await page.getByRole('button', { name: /10086.*历史账单/ }).click();
    await page.getByRole('button', { name: '复制验证码' }).click();
    await page.getByRole('status').filter({ hasText: '验证码已复制' }).waitFor();
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), '482193');
    await page.getByRole('button', { name: '返回短信' }).click();
    await page.getByRole('textbox', { name: '搜索号码或短信' }).fill('');

    const hidden = async (value) => page.evaluate((background) => {
      if (background) Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
      else Reflect.deleteProperty(document, 'visibilityState');
      document.dispatchEvent(new Event('visibilitychange'));
    }, value);

    await hidden(true);
    await page.getByRole('button', { name: '刷新短信' }).evaluate((button) => button.click());
    await page.waitForTimeout(300);
    assert.equal(reads, 1);
    await hidden(false);
    mode = 'empty';
    await page.getByRole('button', { name: '刷新短信' }).click();
    await page.getByText('暂无短信').waitFor();
    assert.equal(reads, 2);

    mode = 'unavailable';
    await page.getByRole('button', { name: '刷新短信' }).click();
    await page.getByRole('alert').filter({ hasText: /设备短信服务暂不可用/ }).waitFor();
    mode = 'ready';
    await page.getByRole('button', { name: '刷新短信' }).click();
    await page.getByText('10086', { exact: true }).waitFor();

    const nav = page.getByRole('navigation', { name: '主导航' });
    await nav.getByRole('link', { name: '设置' }).click();
    await page.getByRole('link', { name: /我的设备/ }).click();
    await page.getByRole('button', { name: '添加设备' }).click();
    await page.getByRole('textbox', { name: 'API 地址' }).fill(secondAddress);
    await page.getByRole('textbox', { name: '设备名称（可选）' }).fill('短信备用设备');
    await page.getByRole('button', { name: '保存设备' }).click();
    await page.getByRole('button', { name: '切换到 短信备用设备' }).click();
    await page.waitForURL('**/#/status');
    await nav.getByRole('link', { name: '短信' }).click();
    await page.getByText('第二台设备').waitFor();
    assert.equal(await page.getByText('10086', { exact: true }).count(), 0);
    mode = 'expired';
    await page.getByRole('button', { name: '刷新短信' }).click();
    await page.getByText('登录已过期，请重新登录').waitFor();
    assert.equal(await page.getByText('第二台设备').count(), 0);
    assert.deepEqual(sent, []);
    console.log('SMS browser: search, copy/paste, one list plus one refresh, background quiet, WMS error, device switch and 401 clear');
  } finally {
    await browser.close();
  }
}

run().catch((error) => { console.error(error); process.exitCode = 1; });
