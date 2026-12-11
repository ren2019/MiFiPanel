#!/usr/bin/env node
const assert = require('node:assert/strict');
const { readFile, writeFile } = require('node:fs/promises');
const { join } = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_PATH);

const [journey, origin, evidence] = process.argv.slice(2);

async function verifySession(page, record, responses) {
  const nav = page.getByRole('navigation', { name: '主导航' });
  const tab = (name) => nav.getByRole('link', { name, exact: true });
  const gate = page.getByRole('heading', { name: '登录设备', exact: true });
  const list = page.getByRole('heading', { name: '设备 SIM 短信' });
  const password = page.getByLabel('OpenUI 密码');
  const remember = page.getByRole('checkbox', { name: '记住此设备的登录' });
  const client = page.getByText('Demo laptop', { exact: true });

  const submit = async (value, status) => {
    await password.fill(value);
    const response = page.waitForResponse((reply) =>
      new URL(reply.url()).pathname === '/api/auth/login' && reply.request().method() === 'POST');
    await page.getByRole('button', { name: '登录并继续' }).click();
    assert.equal((await response).status(), status);
  };

  await page.goto(origin);
  await page.locator('main header').getByText('设备在线', { exact: true }).waitFor();
  await page.getByText('76', { exact: true }).waitFor();
  assert.equal(await client.count(), 0);
  assert.equal(responses.some(({ path }) => path === '/api/dashboard'), false);
  await record('01-public-status', 'Open the PWA in a clean context and wait for public telemetry');

  await tab('短信').click();
  await gate.waitFor();
  assert.equal(await list.count(), 0);
  await submit('wrong', 401);
  await page.getByRole('alert').filter({ hasText: '密码错误或设备拒绝登录' }).waitFor();
  await record('02-rejected-login', 'Open SMS from the bottom navigation and submit the wrong password');

  await remember.check();
  await submit('demo', 200);
  await list.waitFor();
  await page.getByText(/测试短信：验证码为 482193/).waitFor();
  await page.reload();
  await list.waitFor();
  await page.getByText(/测试短信：验证码为 482193/).waitFor();
  await record('03-remembered-sms', 'Check remember, log in, and reload the original SMS route');

  await tab('状态').click();
  await client.waitFor();
  assert.ok(responses.some(({ path, status }) => path === '/api/dashboard' && status === 200));
  await record('04-private-status', 'Open status and wait for the authenticated device list');

  await tab('设置').click();
  await page.getByRole('button', { name: '退出当前设备登录' }).click();
  await tab('短信').click();
  await gate.waitFor();
  await page.goto(origin + '/#/sms');
  await gate.waitFor();
  assert.equal(await list.count(), 0);
  assert.equal(await page.getByText(/验证码为 482193/).count(), 0);
  await record('05-logged-out-deep-link', 'Log out and reopen SMS from its direct URL');

  assert.equal(await remember.isChecked(), false);
  await submit('demo', 200);
  await list.waitFor();
  await page.reload();
  await gate.waitFor();
  await record('06-unremembered-reload', 'Log in without remember and reload to verify the private gate returns');
}

async function verifyDiagnostics(page, record) {
  await page.goto(origin);
  await page.locator('main header').getByText('设备在线', { exact: true }).waitFor();
  await page.getByRole('navigation', { name: '主导航' }).getByRole('link', { name: '诊断' }).click();
  await page.getByRole('heading', { name: '实时诊断' }).waitFor();
  await page.getByRole('radio', { name: '5 分钟', exact: true }).click();
  await page.getByRole('button', { name: '暂停', exact: true }).click();
  await page.getByRole('button', { name: '继续', exact: true }).waitFor();
  await page.getByRole('button', { name: '导出 CSV', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '导出诊断 CSV' });
  await dialog.waitFor();
  const times = await dialog.locator('time').evaluateAll((elements) => elements.map((element) => element.dateTime));
  assert.equal(times.length, 4, 'CSV preview must report actual sample coverage');
  await record('01-csv-preview', 'Choose 5 minutes, pause, and open CSV export', dialog);
  const pending = page.waitForEvent('download');
  await dialog.getByRole('button', { name: '下载 CSV' }).click();
  const download = await pending;
  assert.match(download.suggestedFilename(), /^mifipanel-diagnostics-5min-.*\.csv$/);
  const file = join(evidence, download.suggestedFilename());
  await download.saveAs(file);
  const csv = await readFile(file, 'utf8');
  assert.equal(csv.charCodeAt(0), 0xfeff);
  // Mock labels and timestamps are single-line. Each field is quoted by the app.
  const rows = csv.slice(1).trimEnd().split('\r\n').map((line) =>
    [...line.matchAll(/"((?:[^"]|"")*)"(?:,|$)/g)].map((match) => match[1].replaceAll('""', '"')));
  const [header, ...data] = rows;
  assert.ok(data.every((row) => row.length === header.length));
  const [window, ...readings] = data.map((row) => Object.fromEntries(header.map((name, index) => [name, row[index]])));
  assert.equal(window.record_type, 'window');
  assert.equal(window.window_minutes, '5');
  assert.deepEqual([window.window_from, window.window_to, window.coverage_from, window.coverage_to], times);
  assert.equal(new Set(readings.filter((row) => row.record_type === 'sample').map((row) => row.metric)).size, 10);
  assert.ok(readings.every((row) => Date.parse(row.observed_time) >= Date.parse(window.window_from)
    && Date.parse(row.observed_time) <= Date.parse(window.window_to)));
  await dialog.waitFor({ state: 'hidden' });
  await page.getByRole('button', { name: '继续' }).click();
  await page.getByRole('button', { name: '暂停', exact: true }).waitFor();
  await record('02-csv-downloaded', 'Download CSV, compare its window and coverage with the preview, and resume');
}

async function run() {
  assert.ok(journey === 'session' || journey === 'diagnostics');
  assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH });
  const responses = [];
  const errors = [];
  try {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 }, acceptDownloads: true, serviceWorkers: 'block',
    });
    await context.route('**/*', (route) =>
      new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    const page = await context.newPage();
    page.on('pageerror', (error) => errors.push(String(error)));
    page.on('response', (response) => {
      const { pathname } = new URL(response.url());
      if (pathname.startsWith('/api/')) responses.push({
        method: response.request().method(), path: pathname, status: response.status(),
      });
    });
    const record = async (name, action, locator = page.locator('main')) => {
      console.log(`${name} ${page.url()} ${action}`);
      await writeFile(join(evidence, name + '.aria.txt'), await locator.ariaSnapshot());
      await page.screenshot({ path: join(evidence, name + '.png'), fullPage: true });
    };
    try {
      if (journey === 'session') await verifySession(page, record, responses);
      else await verifyDiagnostics(page, record);
      assert.deepEqual(errors, []);
      console.log(`PASS ${journey} (Chromium ${browser.version()})`);
    } catch (error) {
      await record('failure', 'Capture the last visible browser state').catch(() => {});
      throw error;
    }
  } finally {
    await browser.close();
    await writeFile(join(evidence, 'browser.json'), JSON.stringify({ responses, errors }, null, 2) + '\n');
  }
}

run().catch((error) => { console.error(error); process.exitCode = 1; });
