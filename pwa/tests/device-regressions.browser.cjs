const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_PATH ?? 'playwright');

const origin = process.env.PWA_DEVICES_ORIGIN ?? 'http://127.0.0.1:4198';
const button = (page, name) => page.getByRole('button', { name, exact: true });
const tab = (page, route) => page.goto(`${origin}/#/${route}`);

async function openDeviceAction(page, device, action) {
  await button(page, '管理 ' + device).click();
  await page.getByRole('menuitem', { name: action, exact: true }).click();
}

async function addDevice(page, address, name) {
  await button(page, '添加设备').click();
  await page.getByRole('textbox', { name: 'API 地址', exact: true }).fill(address);
  await page.getByRole('textbox', { name: '设备名称（可选）' }).fill(name);
  await button(page, '保存设备').click();
  await button(page, '管理 ' + name).waitFor();
}

async function removalClearsOtherTabs(context) {
  const first = await context.newPage();
  const second = await context.newPage();
  first.setDefaultTimeout(5000);
  second.setDefaultTimeout(5000);
  await tab(first, 'sms');
  await first.getByLabel('OpenUI 密码').fill('demo');
  await button(first, '登录并继续').click();
  await first.getByRole('heading', { name: '设备 SIM 短信' }).waitFor();
  assert.equal(await first.evaluate(() => localStorage.getItem('mifipanel.session:/api')), null);

  await tab(second, 'devices');
  await button(second, '管理 当前设备').click();
  await second.getByRole('menuitem', { name: '移除', exact: true }).click();
  await button(second.getByRole('dialog'), '移除设备').click();
  await second.getByText('还没有保存的设备。').waitFor();

  await first.bringToFront();
  await tab(first, 'sms');
  await first.getByRole('heading', { name: '请选择设备' }).waitFor();
}

async function emptyReadingsDoNotSwitch(context) {
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  const alternate = origin + '/unavailable/api';
  let data = { auth_mode: 'openui', data_usage: { day: null, month: null, total: null } };
  await page.route(alternate + '/public/dashboard', route => route.fulfill({ json: { ok: true, data } }));
  await tab(page, 'devices');
  await button(page, '添加设备').click();
  await page.getByRole('textbox', { name: 'API 地址', exact: true }).fill(alternate);
  await page.getByRole('textbox', { name: '设备名称（可选）' }).fill('预检设备');
  await button(page, '保存设备').click();
  await button(page, '切换到 预检设备').click();
  await page.getByRole('alert').filter({ hasText: '未返回可读取' }).waitFor();
  assert.equal(new URL(page.url()).hash, '#/devices');
  assert.equal(await page.evaluate(() => localStorage.getItem('mifipanel.address')), null);
  data = { auth_mode: 'openui', battery: { capacity: 0 } };
  await button(page, '重试连接 预检设备').click();
  await page.getByRole('heading', { name: '预检设备', exact: true }).waitFor();
  assert.equal(new URL(page.url()).hash, '#/status');
}

async function removalCancelsPendingSwitch(context) {
  const first = await context.newPage();
  const second = await context.newPage();
  first.setDefaultTimeout(5000);
  second.setDefaultTimeout(5000);
  const alternate = origin + '/pending/api';
  const dashboard = alternate + '/public/dashboard';
  let release;
  const wait = new Promise((resolve) => { release = resolve; });
  await first.route(dashboard, async (route) => {
    await wait;
    await route.fulfill({ json: { ok: true, data: { battery: { capacity: 60 } } } });
  });

  try {
    await tab(first, 'devices');
    await button(first, '添加设备').click();
    await first.getByRole('textbox', { name: 'API 地址', exact: true }).fill(alternate);
    await first.getByRole('textbox', { name: '设备名称（可选）' }).fill('待切换设备');
    await button(first, '保存设备').click();
    const pending = first.waitForRequest(dashboard);
    await button(first, '切换到 待切换设备').click();
    await pending;

    await tab(second, 'devices');
    await button(second, '管理 待切换设备').click();
    await second.getByRole('menuitem', { name: '移除', exact: true }).click();
    await button(second.getByRole('dialog'), '移除设备').click();
    await second.getByText('待切换设备', { exact: true }).waitFor({ state: 'hidden' });
    release();
    await first.getByRole('alert').filter({ hasText: /已移除/ }).waitFor();
    assert.equal(new URL(first.url()).hash, '#/devices');
  } finally {
    release();
  }
}

async function pendingSwitchRequiresSameProfile(context) {
  const first = await context.newPage();
  const second = await context.newPage();
  first.setDefaultTimeout(5000);
  second.setDefaultTimeout(5000);
  const alternate = origin + '/pending-replacement/api';
  const dashboard = alternate + '/public/dashboard';
  let release;
  const wait = new Promise((resolve) => { release = resolve; });
  await first.route(dashboard, async (route) => {
    await wait;
    await route.fulfill({ json: { ok: true, data: { battery: { capacity: 60 } } } });
  }, { times: 1 });
  try {
    await tab(first, 'devices');
    await addDevice(first, alternate, 'Original');
    const pending = first.waitForRequest(dashboard);
    await button(first, '切换到 Original').click();
    await pending;

    await tab(second, 'devices');
    await openDeviceAction(second, 'Original', '移除');
    await button(second.getByRole('dialog'), '移除设备').click();
    await addDevice(second, alternate, 'Replacement');
    await button(first, '管理 Replacement').waitFor();
    const replacementPending = await first.getByRole('status').filter({ hasText: '正在读取…' }).count();
    release();
    await Promise.race([
      first.getByRole('alert').filter({ hasText: /已移除/ }).waitFor(),
      first.waitForURL('**/#/status'),
    ]);
    assert.equal(new URL(first.url()).hash, '#/devices');
    assert.equal(await first.evaluate(() => localStorage.getItem('mifipanel.address')), null);
    assert.equal(replacementPending, 0);

    const renamed = new Promise((resolve) => { release = resolve; });
    await first.route(dashboard, async (route) => {
      await renamed;
      await route.fulfill({ json: { ok: true, data: { battery: { capacity: 60 } } } });
    });
    const retry = first.waitForRequest(dashboard);
    await button(first, '切换到 Replacement').click();
    await retry;
    await openDeviceAction(second, 'Replacement', '编辑');
    await second.getByRole('textbox', { name: '设备名称（可选）' }).fill('Renamed');
    await button(second, '保存设备').click();
    await button(first, '管理 Renamed').waitFor();
    release();
    await first.waitForURL('**/#/status');
    await first.getByRole('heading', { name: 'Renamed', exact: true }).waitFor();
  } finally {
    release();
  }
}

async function staleEditCannotRestoreRemovedDevice(context) {
  const first = await context.newPage();
  const second = await context.newPage();
  first.setDefaultTimeout(5000);
  second.setDefaultTimeout(5000);
  const alternate = origin + '/spare/api';

  await tab(first, 'devices');
  await addDevice(first, alternate, 'Spare');
  await openDeviceAction(first, 'Spare', '编辑');
  const dialog = first.getByRole('dialog');
  const name = dialog.getByRole('textbox', { name: '设备名称（可选）' });
  await name.fill('Renamed');

  await tab(second, 'devices');
  await openDeviceAction(second, 'Spare', '移除');
  await button(second.getByRole('dialog'), '移除设备').click();
  await button(second, '管理 Spare').waitFor({ state: 'hidden' });
  await button(dialog, '保存设备').click();
  assert.deepEqual(await first.evaluate(() => JSON.parse(localStorage.getItem('mifipanel.profiles'))
    .map((profile) => profile.address)), ['/api']);
  await dialog.getByRole('alert').filter({ hasText: /已移除或更改/ }).waitFor();
  assert.equal(await name.inputValue(), 'Renamed');
}

async function implicitActiveDeviceCanBeEdited(context) {
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  await tab(page, 'devices');
  assert.equal(await page.evaluate(() => localStorage.getItem('mifipanel.profiles')), null);
  await openDeviceAction(page, '当前设备', '编辑');
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', { name: '设备名称（可选）' }).fill('Primary');
  await button(dialog, '保存设备').click();
  await page.reload();
  await button(page, '管理 Primary').waitFor();
  await page.getByText('默认设备', { exact: true }).waitFor();
}

async function otherTabsRefreshWithoutSelectedDevice(context) {
  const first = await context.newPage();
  const second = await context.newPage();
  first.setDefaultTimeout(5000);
  second.setDefaultTimeout(5000);

  await tab(first, 'devices');
  await tab(second, 'devices');
  await openDeviceAction(first, '当前设备', '移除');
  await button(first.getByRole('dialog'), '移除设备').click();
  await second.getByText('还没有保存的设备。').waitFor();

  await addDevice(first, origin + '/spare/api', 'Spare');
  await button(second, '管理 Spare').waitFor();
  await openDeviceAction(first, 'Spare', '移除');
  await button(first.getByRole('dialog'), '移除设备').click();
  await second.getByText('还没有保存的设备。').waitFor();
}

async function staleRemovalCannotDeleteReplacement(context) {
  const first = await context.newPage();
  const second = await context.newPage();
  first.setDefaultTimeout(5000);
  second.setDefaultTimeout(5000);
  const alternate = origin + '/spare/api';

  await tab(first, 'devices');
  await addDevice(first, alternate, 'Spare');
  await tab(second, 'devices');
  await openDeviceAction(second, 'Spare', '移除');
  const dialog = second.getByRole('dialog');

  await openDeviceAction(first, 'Spare', '移除');
  await button(first.getByRole('dialog'), '移除设备').click();
  await addDevice(first, alternate, 'Spare');
  await button(dialog, '移除设备').click();
  assert.deepEqual(await second.evaluate(() => JSON.parse(localStorage.getItem('mifipanel.profiles'))
    .map((profile) => profile.address)), ['/api', alternate]);
  await dialog.getByRole('alert').filter({ hasText: /已移除或更改/ }).waitFor();
}

async function dialogsRestoreFocus(context) {
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  await tab(page, 'devices');
  const add = button(page, '添加设备');
  await add.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog');
  await dialog.waitFor();
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
  await page.waitForFunction(() => document.activeElement?.textContent.trim() === '添加设备');

  const manage = button(page, '管理 当前设备');
  await manage.focus();
  await page.keyboard.press('Enter');
  const edit = page.getByRole('menuitem', { name: '编辑', exact: true });
  await edit.waitFor();
  await edit.focus();
  await page.keyboard.press('Enter');
  await dialog.waitFor();
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === '管理 当前设备');
}

async function diagnosticsShowsLiveWanWhilePaused(context) {
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  await page.clock.install();
  let wan = true;
  let stale = false;
  await page.route(origin + '/api/public/dashboard', route => route.fulfill({
    json: { ok: true, data: { battery: { capacity: 76 }, wan: { up: wan }, sources: { wan: { stale } } } },
  }));
  await tab(page, 'diagnostics');
  await page.getByText(/移动网络已连接/).waitFor();
  await button(page, '暂停').click();
  wan = false;
  await page.clock.runFor(6000);
  await page.getByText(/移动网络未连接/).waitFor();
  await button(page, '继续').waitFor();
  stale = true;
  await page.clock.runFor(6000);
  await page.getByText(/移动网络状态未知/).waitFor();
  await button(page, '继续').waitFor();
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH });
  try {
    const scenarios = [
      removalClearsOtherTabs, removalCancelsPendingSwitch, pendingSwitchRequiresSameProfile, emptyReadingsDoNotSwitch,
      staleEditCannotRestoreRemovedDevice, implicitActiveDeviceCanBeEdited,
      otherTabsRefreshWithoutSelectedDevice, staleRemovalCannotDeleteReplacement,
      dialogsRestoreFocus, diagnosticsShowsLiveWanWhilePaused,
    ];
    const results = await Promise.allSettled(scenarios.map(async (scenario) => {
      const context = await browser.newContext({ serviceWorkers: 'block' });
      try {
        await scenario(context);
        console.log(`PASS ${scenario.name}`);
      } finally {
        await context.close();
      }
    }));
    const failures = results.flatMap((result, index) => result.status === 'fulfilled' ? [] : [
      `FAIL ${scenarios[index].name}: ${result.reason.message}`,
    ]);
    assert.equal(failures.length, 0, failures.join('\n'));
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
