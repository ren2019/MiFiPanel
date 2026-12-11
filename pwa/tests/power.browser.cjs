const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_PATH ?? 'playwright');

const origin = process.env.PWA_POWER_ORIGIN ?? 'http://127.0.0.1:4211';
const recovered = '设备已恢复连接，已读取公开状态。';
const unknown = '未能确认设备是否完成操作。请核对设备状态后再试。';

function holdRequest() {
  let arrived;
  let release;
  const entered = new Promise((resolve) => { arrived = resolve; });
  const held = new Promise((resolve) => { release = resolve; });
  return { entered, wait() { arrived(); return held; }, release };
}

async function openPower(browser, privateResponse = 'valid') {
  const page = await browser.newPage({ serviceWorkers: 'block' });
  page.setDefaultTimeout(5000);
  await page.clock.install();
  await page.addInitScript(() => {
    localStorage.setItem('mifipanel.session:/api', 'fixture-token');
  });

  const device = { online: true, telemetry: true, session: true, privateResponse, write: 'accepted', writes: [], publicReads: [],
    pending: 0, maxPending: 0, holdPublic: null, holdPrivate: null, holdWrite: null };
  const success = (route, data) => route.fulfill({ json: { ok: true, data } });
  await page.route(/\/(?:api|other-api)\//, async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace(/^\/other-api\//, '/api/');
    const bearer = request.headers().authorization;
    if (path === '/api/public/dashboard') {
      device.publicReads.push(bearer);
      device.pending++;
      device.maxPending = Math.max(device.maxPending, device.pending);
      try {
        await device.holdPublic?.wait();
        if (!device.online) return await route.fulfill({ status: 502, body: 'OpenUI unavailable' });
        return await success(route, { auth_mode: 'zte', ...(device.telemetry ? { battery: { capacity: 92 } } : {}) });
      } finally {
        device.pending--;
      }
    }
    if (path === '/api/dashboard' || path === '/api/network/clients') {
      if (!device.session) {
        await device.holdPrivate?.wait();
        return route.fulfill({ status: 401, json: { ok: false } });
      }
      if (path === '/api/dashboard') {
        if (device.privateResponse === 'html') {
          return route.fulfill({ contentType: 'text/html', body: '<h1>Gateway login</h1>' });
        }
        if (device.privateResponse === 'unavailable') return route.fulfill({ status: 502, body: 'offline' });
        if (typeof device.privateResponse === 'object') return success(route, device.privateResponse);
        return success(route, { device: { hostname: 'fixture-u60', uptime_secs: 0 }, battery: { capacity: 92 } });
      }
      return success(route, []);
    }
    if (path === '/api/auth/login') return success(route, { token: 'refreshed-fixture-token' });
    assert.ok(['/api/device/reboot', '/api/device/shutdown'].includes(path), path);
    assert.equal(request.method(), 'POST');
    assert.equal(request.headers()['x-confirm'], 'true');
    assert.equal(bearer, 'Bearer fixture-token');
    device.writes.push(path);
    await device.holdWrite?.wait();
    if (device.write === 'unacknowledged') return route.abort('timedout');
    if (device.write === 'html') return route.fulfill({ contentType: 'text/html', body: '<h1>Gateway login</h1>' });
    if (device.write === 'rejected') return route.fulfill({ status: 400, json: { ok: false, error: '拒绝执行' } });
    return success(route, {});
  });

  await page.goto(origin + '/#/power');
  const button = (name) => page.getByRole('button', { name, exact: true });
  await button('重启设备').waitFor();
  async function confirm(name, accept) {
    const dialog = page.waitForEvent('dialog');
    const clicked = button(name).click();
    const prompt = await dialog;
    const text = prompt.message();
    if (accept) await prompt.accept();
    else await prompt.dismiss();
    await clicked;
    return text;
  }
  return { page, device, button, confirm, status: (text) => page.getByRole('status').filter({ hasText: text }).waitFor() };
}

async function verifyReboot(browser) {
  const { page, device, button, confirm, status } = await openPower(browser);
  const publicProbe = holdRequest();
  const sessionCheck = holdRequest();
  try {
    await confirm('重启设备', false);
    assert.deepEqual(device.writes, []);
    await confirm('重启设备', true);
    await status('重启请求已提交，正在等待设备离线。');
    assert.ok(await button('重启设备').isDisabled());
    assert.ok(await button('关机').isDisabled());
    await page.clock.runFor(2400);
    assert.equal(await page.getByText(recovered, { exact: true }).count(), 0);

    device.online = false;
    device.holdPublic = publicProbe;
    await page.clock.runFor(2400);
    await publicProbe.entered;
    await page.getByRole('link', { name: '设置', exact: true }).click();
    await page.evaluate(() => { location.hash = '#/power'; });
    await page.clock.runFor(2000);
    assert.equal(device.maxPending, 1);
    device.holdPublic = null;
    publicProbe.release();
    await status('设备连接已中断，正在等待重启后恢复。');

    device.session = false;
    device.holdPrivate = sessionCheck;
    device.online = true;
    await page.clock.runFor(2500);
    await status(recovered);
    await sessionCheck.entered;
    assert.equal(await button('关机').isDisabled(), true);
    sessionCheck.release();
    await button('重新登录').waitFor();
    await status(recovered);
    assert.deepEqual(device.writes, ['/api/device/reboot']);
    assert.ok(device.publicReads.length >= 3);
    assert.ok(device.publicReads.every((header) => header === undefined));
    assert.equal(device.maxPending, 1);
  } finally {
    publicProbe.release();
    sessionCheck.release();
    await page.close();
  }
}

async function verifyShutdownRecovery(browser, receipt) {
  const { page, device, confirm, status } = await openPower(browser);
  try {
    device.write = receipt;
    device.online = false;
    await confirm('关机', true);
    await status('未收到关机回执，正在检测设备连接。');
    await page.clock.runFor(2500);
    await status('请在设备旁按电源键重新开机。');
    device.session = false;
    device.online = true;
    device.telemetry = false;
    await page.clock.runFor(2500);
    await status('请在设备旁按电源键重新开机。');
    device.telemetry = true;
    await page.clock.runFor(2500);
    await status('设备已恢复连接，仍无法确认关机请求是否执行。');
    assert.deepEqual(device.writes, ['/api/device/shutdown']);
    assert.ok(device.publicReads.every((header) => header === undefined));
  } finally { await page.close(); }
}

async function verifyUnknownAndRejected(browser) {
  const { page, device, button, confirm, status } = await openPower(browser);
  try {
    device.write = 'rejected';
    await confirm('重启设备', true);
    await status('拒绝执行');
    assert.equal(await button('关机').isEnabled(), true);

    device.write = 'accepted';
    await confirm('关机', true);
    await status('关机请求已提交，正在等待设备离线。');
    await page.clock.fastForward(185_000);
    await status(unknown);
    assert.deepEqual(device.writes, ['/api/device/reboot', '/api/device/shutdown']);

    await confirm('重启设备', true);
    await status('重启请求已提交，正在等待设备离线。');
    device.online = false;
    await page.clock.runFor(2500);
    await status('设备连接已中断，正在等待重启后恢复。');
    await page.clock.fastForward(185_000);
    await status(unknown);
    assert.deepEqual(device.writes, ['/api/device/reboot', '/api/device/shutdown', '/api/device/reboot']);
  } finally { await page.close(); }
}

async function verifyShutdownTimeout(browser) {
  const { page, device, button, confirm, status } = await openPower(browser);
  try {
    assert.match(await confirm('关机', true), /实体电源键/);
    await status('关机请求已提交，正在等待设备离线。');
    device.online = false;
    device.privateResponse = 'unavailable';
    await page.clock.runFor(2500);
    await status('请在设备旁按电源键重新开机。');
    await page.clock.fastForward(185_000);
    await status('未能确认设备是否完成操作。请在设备旁按电源键重新开机。');
    assert.ok(await button('关机').isDisabled());
    assert.ok(await button('重启设备').isDisabled());
    assert.deepEqual(device.writes, ['/api/device/shutdown']);

    device.online = true;
    device.privateResponse = 'valid';
    await page.clock.runFor(15_500);
    await page.waitForFunction(() => [...document.querySelectorAll('button')].some(
      (button) => button.textContent === '关机' && !button.disabled));
  } finally { await page.close(); }
}

async function verifyInvalidSessionRead(browser, responseAfterLogin) {
  const { page, device, button, confirm, status } = await openPower(browser);
  try {
    await confirm('重启设备', true);
    await status('重启请求已提交，正在等待设备离线。');
    device.online = false;
    await page.clock.runFor(2500);
    await status('设备连接已中断，正在等待重启后恢复。');
    device.online = true;
    device.privateResponse = 'html';
    await page.clock.runFor(2500);
    await status(recovered);
    await status('无法核对管理登录状态。设备状态接口未返回有效读数');
    assert.ok(await button('关机').isDisabled());
    assert.ok(await button('重启设备').isDisabled());
    await button('重新登录').click();
    await page.getByRole('heading', { name: '登录设备' }).waitFor();
    device.privateResponse = responseAfterLogin;
    await page.getByLabel('原厂管理密码').fill('fixture-password');
    const dashboard = page.waitForResponse((response) => new URL(response.url()).pathname === '/api/dashboard');
    await button('登录并继续').click();
    await dashboard;
    await status('无法核对管理登录状态。设备状态接口未返回有效读数');
    assert.ok(await button('关机').isDisabled(), 'Signing in must not replace the private dashboard check');

    device.privateResponse = 'valid';
    await page.clock.runFor(15_500);
    await page.waitForFunction(() => [...document.querySelectorAll('button')].some(
      (button) => button.textContent === '关机' && !button.disabled));
    assert.deepEqual(device.writes, ['/api/device/reboot']);
  } finally { await page.close(); }
}

async function verifyInitialSessionRead(browser, privateResponse) {
  const { page, device, button, status } = await openPower(browser, privateResponse);
  try {
    await status('无法核对管理登录状态。设备状态接口未返回有效读数');
    assert.ok(await button('重启设备').isDisabled());
    assert.ok(await button('关机').isDisabled());
    assert.deepEqual(device.writes, []);
  } finally { await page.close(); }
}

async function verifyDeviceSwitch(browser) {
  const { page, device, confirm, status } = await openPower(browser);
  const write = holdRequest();
  try {
    device.holdWrite = write;
    await confirm('重启设备', true);
    await write.entered;
    await page.getByRole('link', { name: '设置', exact: true }).click();
    await page.getByRole('link', { name: /我的设备/ }).click();
    await page.getByRole('button', { name: '添加设备' }).click();
    await page.getByRole('textbox', { name: 'API 地址' }).fill(origin + '/other-api');
    await page.getByRole('textbox', { name: '设备名称（可选）' }).fill('备用设备');
    await page.getByRole('button', { name: '保存设备' }).click();
    await page.getByRole('button', { name: '切换到 备用设备' }).click();
    await page.waitForURL('**/#/status');
    write.release();
    await page.getByRole('link', { name: /我的设备/ }).click();
    await page.getByRole('button', { name: '切换到 默认连接' }).click();
    await page.waitForURL('**/#/status');
    await page.evaluate(() => { location.hash = '#/power'; });
    await status(unknown);
    assert.deepEqual(device.writes, ['/api/device/reboot']);
  } finally {
    write.release();
    await page.close();
  }
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH });
  try {
    await verifyReboot(browser);
    await verifyShutdownRecovery(browser, 'unacknowledged');
    await verifyShutdownRecovery(browser, 'html');
    await verifyUnknownAndRejected(browser);
    await verifyDeviceSwitch(browser);
    await verifyShutdownTimeout(browser);
    await verifyInvalidSessionRead(browser, 'html');
    await verifyInvalidSessionRead(browser, { battery: {} });
    await verifyInitialSessionRead(browser, 'html');
    await verifyInitialSessionRead(browser, { auth_mode: 'zte', battery: { capacity: 92 }, wan: { up: true } });
    await verifyInitialSessionRead(browser, { device: { hostname: 'fixture-u60', uptime_secs: '0' } });
    console.log('Power browser: confirmation, single writes and probes, recovery, lost receipt, session expiry, timeout, rejection, device switch, and invalid private read');
  } finally { await browser.close(); }
})().catch((error) => { console.error(error); process.exitCode = 1; });
