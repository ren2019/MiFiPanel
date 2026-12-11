const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_PATH ?? 'playwright');
const origin = process.env.PWA_DEVICES_ORIGIN ?? 'http://127.0.0.1:4198';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const input = (scope, name) => scope.getByRole('textbox', { name, exact: true });
const dialog = (page) => page.getByRole('dialog');
const row = (page, address) => page.locator('.device-profile')
  .filter({ has: page.getByText(address, { exact: true }) });
const avatar = (scope) => scope.locator('.device-avatar');
const statusSwitch = (page) => page.getByRole('link', { name: /我的设备/ });

async function expectAvatar(scope, character) {
  await avatar(scope).getByText(character, { exact: true }).waitFor();
}

async function openAction(scope, item) {
  await scope.getByRole('button', { name: /^管理 / }).click();
  await scope.page().getByRole('menuitem', { name: item, exact: true }).click();
}

async function saveAvatar(page, device, value) {
  await openAction(device, '编辑');
  await input(dialog(page), '头像字符').fill(value);
  await button(dialog(page), '保存设备').click();
  await dialog(page).waitFor({ state: 'hidden' });
  await expectAvatar(device, value.trim());
}

async function rename(page, device, name) {
  await openAction(device, '编辑');
  await input(dialog(page), '设备名称（可选）').fill(name);
  await button(dialog(page), '保存设备').click();
  await dialog(page).waitFor({ state: 'hidden' });
  await device.getByText(name.trim(), { exact: true }).waitFor();
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH });
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    context.setDefaultTimeout(7000);
    const errors = [];
    context.on('page', (page) => page.on('pageerror', (error) => errors.push(error.message)));
    await context.route((url) => url.origin === origin && /\/api\//.test(url.pathname), async (route) => {
      const path = new URL(route.request().url()).pathname;
      const success = (data) => route.fulfill({ json: { ok: true, data } });
      if (path.endsWith('/public/dashboard')) return success({ battery: { capacity: 76 }, auth_mode: 'openui' });
      if (path.endsWith('/auth/login')) return success({ token: 'avatar-test' });
      if (path.endsWith('/dashboard')) return success({ battery: { capacity: 76 }, device: { hostname: 'mock' } });
      if (path.endsWith('/network/clients')) return success([]);
      throw new Error(path);
    });

    let page = await context.newPage();
    await page.goto(origin + '/#/status');
    await expectAvatar(statusSwitch(page), '当');
    await statusSwitch(page).click();
    const primary = row(page, '/api');
    await expectAvatar(primary, '当');
    assert.equal(await page.evaluate(() => localStorage.getItem('mifipanel.profiles')), null);

    const family = '🧑🏽‍💻';
    await primary.getByRole('button', { name: /^管理 / }).click();
    const actions = page.getByRole('menuitem');
    assert.deepEqual(await actions.allTextContents(), ['编辑', '移除']);
    await actions.getByText('编辑', { exact: true }).click();
    await input(dialog(page), '设备名称（可选）').fill('随身热点');
    await input(dialog(page), '头像字符').fill(`  ${family}  `);
    await button(dialog(page), '保存设备').click();
    await dialog(page).waitFor({ state: 'hidden' });
    await primary.getByText('随身热点', { exact: true }).waitFor();
    await expectAvatar(primary, family);
    await page.getByRole('link', { name: '状态', exact: true }).click();
    await expectAvatar(statusSwitch(page), family);
    const other = await context.newPage();
    await other.goto(origin + '/#/status');
    await expectAvatar(statusSwitch(other), family);

    await statusSwitch(page).click();
    await openAction(primary, '编辑');
    await input(dialog(page), '设备名称（可选）').fill('无效草稿');
    for (const invalid of ['', ' \u3000 ', 'AB', '💻👍', '\u200b', '\u0301']) {
      await input(dialog(page), '头像字符').fill(invalid);
      await button(dialog(page), '保存设备').click();
      await dialog(page).getByRole('alert').filter({ hasText: '请输入一个可见字符' }).waitFor();
      assert.equal(await input(dialog(page), '头像字符').inputValue(), invalid);
      await expectAvatar(statusSwitch(other), family);
    }
    await page.keyboard.press('Escape');
    await dialog(page).waitFor({ state: 'hidden' });
    await expectAvatar(primary, family);
    await primary.getByText('随身热点', { exact: true }).waitFor();

    await rename(page, primary, '  u60 Pro  ');
    await expectAvatar(primary, family);
    await openAction(primary, '编辑');
    await button(dialog(page), '恢复默认').click();
    await expectAvatar(statusSwitch(other), family);
    await button(dialog(page), '取消').click();
    await expectAvatar(primary, family);
    await openAction(primary, '编辑');
    await button(dialog(page), '恢复默认').click();
    await button(dialog(page), '保存设备').click();
    await expectAvatar(primary, 'u');
    await expectAvatar(statusSwitch(other), 'u');
    await rename(page, primary, '7号热点');
    await expectAvatar(primary, '7');
    await rename(page, primary, '旅行热点');
    await expectAvatar(primary, '旅');

    const backup = origin + '/backup/api';
    await button(page, '添加设备').click();
    await input(dialog(page), 'API 地址').fill(backup);
    await input(dialog(page), '设备名称（可选）').fill('旅行热点');
    await button(dialog(page), '保存设备').click();
    const secondary = row(page, backup);
    await expectAvatar(secondary, '旅');
    await saveAvatar(page, primary, 'P');
    await saveAvatar(page, secondary, 'e\u0301');
    await primary.getByRole('status').filter({ hasText: '当前设备' }).waitFor();
    assert.equal(await secondary.getByRole('status').filter({ hasText: '当前设备' }).count(), 0);
    await expectAvatar(statusSwitch(other), 'P');

    await other.goto(origin + '/#/devices');
    await openAction(primary, '编辑');
    await input(dialog(page), '设备名称（可选）').fill('过期的编辑');
    await saveAvatar(other, row(other, '/api'), '主');
    await button(dialog(page), '保存设备').click();
    await dialog(page).getByRole('alert').filter({ hasText: '该设备已移除或更改' }).waitFor();
    await page.keyboard.press('Escape');
    await expectAvatar(primary, '主');
    await primary.getByText('旅行热点', { exact: true }).waitFor();

    await button(secondary, '切换到 旅行热点').click();
    await expectAvatar(statusSwitch(page), 'e\u0301');
    await page.reload();
    await expectAvatar(statusSwitch(page), 'e\u0301');
    await page.close();
    page = await context.newPage();
    await page.goto(origin + '/#/status');
    await expectAvatar(statusSwitch(page), 'e\u0301');

    async function login() {
      await page.getByRole('link', { name: '管理', exact: true }).click();
      await page.getByLabel('OpenUI 密码').fill('demo');
      await button(page, '登录并继续').click();
      await page.getByText('设备管理', { exact: true }).waitFor();
      await page.getByRole('link', { name: '状态', exact: true }).click();
      await expectAvatar(statusSwitch(page), 'e\u0301');
    }

    await login();
    await page.getByRole('link', { name: '设置', exact: true }).click();
    await button(page, '退出当前设备登录').click();
    await login();
    await statusSwitch(page).click();
    await expectAvatar(row(page, '/api'), '主');
    await expectAvatar(row(page, backup), 'e\u0301');

    await page.evaluate((origin) => {
      const key = 'mifipanel.profiles';
      const profiles = JSON.parse(localStorage.getItem(key));
      profiles.push(
        { address: origin + '/legacy/whitespace', name: ' \t\u3000', avatar: { malformed: true } },
        { address: origin + '/legacy/lowercase', name: ' \tu60  ', avatar: 'AB' },
        { address: origin + '/legacy/emoji', name: '  🏳️‍🌈 备用' },
      );
      localStorage.setItem(key, JSON.stringify(profiles));
    }, origin);
    await page.reload();
    await avatar(row(page, origin + '/legacy/whitespace')).locator('svg').waitFor();
    await expectAvatar(row(page, origin + '/legacy/lowercase'), 'u');
    await expectAvatar(row(page, origin + '/legacy/emoji'), '🏳️‍🌈');
    assert.deepEqual(errors, []);
    console.log('Device avatars: first launch, graphemes, invalid input, rename and reset, same-name profiles, concurrent edits, switch, reload, reopen and relogin');
  } finally {
    await browser.close();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
