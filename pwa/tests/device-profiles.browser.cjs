const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_PATH ?? 'playwright');
const origin = process.env.PWA_DEVICES_ORIGIN ?? 'http://127.0.0.1:4198';

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    page.setDefaultTimeout(7000);
    const errors = [];
    const reads = [];
    let backupMode = 'offline';
    page.on('pageerror', (error) => errors.push(error.message));
    await page.route(/\/(?:api|backup-api|new-api)\//, async (route) => {
      const { pathname } = new URL(route.request().url());
      const [, base, ...segments] = pathname.split('/');
      const endpoint = segments.join('/');
      const success = (data) => route.fulfill({ json: { ok: true, data } });
      if (endpoint === 'public/dashboard') {
        assert.equal(route.request().headers().authorization, undefined);
        reads.push(base);
        if (base === 'backup-api' && backupMode === 'offline') {
          return route.fulfill({ status: 503, json: { ok: false, error: '设备暂不可达' } });
        }
        if (base === 'backup-api' && backupMode === 'wrong-page') {
          return route.fulfill({ contentType: 'text/html', body: '<h1>Gateway</h1>' });
        }
        return success({ battery: { capacity: base === 'api' ? 76 : 65 }, auth_mode: 'openui' });
      }
      if (endpoint === 'auth/login') return success({ token: 'remembered-' + base });
      if (endpoint === 'dashboard') return success({ device: { hostname: base, uptime_secs: 10 } });
      if (endpoint === 'network/clients') return success([]);
      throw new Error(pathname);
    });

    const button = (name) => page.getByRole('button', { name, exact: true });
    const input = (name) => page.getByRole('textbox', { name, exact: true });
    const listAddresses = async () => {
      const rows = page.locator('.device-profile');
      await rows.first().waitFor();
      return rows.evaluateAll((devices) => devices.map((row) => row.querySelector('.small').textContent));
    };
    const address = () => page.evaluate(() => localStorage.getItem('mifipanel.address'));
    const remembered = (api) => page.evaluate((key) => localStorage.getItem('mifipanel.session:' + key), api);

    async function devices() {
      await page.goto(origin + '/#/devices');
      await page.getByRole('heading', { name: '我的设备' }).waitFor();
    }

    async function menu(name, item) {
      await button('管理 ' + name).click();
      await page.getByRole('menuitem', { name: item, exact: true }).click();
    }

    async function login() {
      await page.getByRole('link', { name: '管理', exact: true }).click();
      await page.getByLabel('OpenUI 密码').fill('demo');
      await page.getByRole('checkbox', { name: '记住此设备的登录' }).check();
      await button('登录并继续').click();
      await page.getByText('设备管理', { exact: true }).waitFor();
    }

    await devices();
    await page.getByText('当前设备 · 可读取').waitFor();
    await button('添加设备').click();
    await input('API 地址').fill(origin + '/api/');
    await button('保存设备').click();
    await page.getByRole('alert').filter({ hasText: '该地址已用于' }).waitFor();
    await input('API 地址').fill(origin + '/backup-api');
    await input('设备名称（可选）').fill('备用热点');
    await button('保存设备').click();
    await button('切换到 备用热点').waitFor();
    assert.deepEqual(await listAddresses(), ['/api', origin + '/backup-api']);
    assert.equal(reads.includes('backup-api'), false);
    await button('切换到 备用热点').click();
    await page.getByRole('alert').filter({ hasText: '设备暂不可达' }).waitFor();
    await page.getByText('当前设备 · 可读取').waitFor();
    assert.equal(await address(), null);
    backupMode = 'wrong-page';
    await button('重试连接 备用热点').click();
    await page.getByRole('alert').filter({ hasText: '未返回可读取' }).waitFor();
    assert.equal(await address(), null);
    backupMode = 'online';
    await button('重试连接 备用热点').click();
    await page.waitForURL('**/#/status');
    assert.equal(await address(), origin + '/backup-api');
    await login();

    await devices();
    assert.deepEqual(await listAddresses(), [origin + '/backup-api', '/api']);
    await page.locator('.device-profile').first().getByText('当前设备 · 可读取', { exact: true }).waitFor();
    await page.locator('.device-profile').nth(1).getByText('默认设备', { exact: true }).waitFor();
    await menu('备用热点', '编辑');
    await input('设备名称（可选）').fill('旅行热点');
    await button('保存设备').click();
    await button('管理 旅行热点').waitFor();
    assert.equal(await remembered(origin + '/backup-api'), 'remembered-backup-api');
    await menu('旅行热点', '编辑');
    await input('API 地址').fill(origin + '/new-api');
    await button('保存设备').click();
    await page.getByText('请选择要连接的设备。').waitFor();
    assert.equal(await address(), '');
    assert.equal(await remembered(origin + '/backup-api'), null);
    assert.equal(reads.includes('new-api'), false);
    assert.deepEqual(await listAddresses(), ['/api', origin + '/new-api']);

    await button('切换到 旅行热点').click();
    await page.waitForURL('**/#/status');
    assert.equal(await address(), origin + '/new-api');
    await login();
    await devices();
    await menu('旅行热点', '移除');
    const confirmation = page.getByRole('dialog');
    await confirmation.getByText(/移除「旅行热点」/).waitFor();
    await confirmation.getByRole('button', { name: '取消' }).click();
    assert.equal(await remembered(origin + '/new-api'), 'remembered-new-api');
    await menu('旅行热点', '移除');
    await confirmation.getByRole('button', { name: '移除设备' }).click();
    await button('切换到 默认连接').waitFor();
    await devices();
    assert.equal(await address(), '');
    assert.equal(await remembered(origin + '/new-api'), null);
    assert.equal(await button('管理 旅行热点').count(), 0);

    await menu('默认连接', '移除');
    await confirmation.getByRole('button', { name: '移除设备' }).click();
    await page.getByText('还没有保存的设备。').waitFor();
    await page.reload();
    await page.getByText('还没有保存的设备。').waitFor();
    await page.getByRole('link', { name: '状态', exact: true }).click();
    await page.getByRole('heading', { name: '请选择设备' }).waitFor();
    await page.evaluate((backup) => {
      localStorage.setItem('mifipanel.profiles', JSON.stringify([
        { address: backup, name: '先添加的设备' }, { address: '/api', name: '后添加的设备' },
      ]));
      localStorage.removeItem('mifipanel.address');
    }, origin + '/backup-api');
    await page.reload();
    await page.getByRole('heading', { name: '先添加的设备' }).waitFor();
    await page.getByRole('link', { name: /我的设备/ }).click();
    await button('切换到 后添加的设备').click();
    await page.waitForURL('**/#/status');
    await page.reload();
    await page.getByRole('heading', { name: '后添加的设备' }).waitFor();
    await page.getByRole('link', { name: /我的设备/ }).click();
    assert.deepEqual(await listAddresses(), ['/api', origin + '/backup-api']);
    await page.locator('.device-profile').nth(1).getByText('默认设备', { exact: true }).waitFor();
    await button('添加设备').click();
    await input('API 地址').fill(origin + '/name-check-api');
    const nameInput = input('设备名称（可选）');
    const mixedName = '👩‍💻'.repeat(8) + 'e\u0301'.repeat(8);
    const overLimit = mixedName + '网';
    for (const value of ['网'.repeat(17), overLimit]) {
      await nameInput.fill(value);
      await button('保存设备').click();
      await page.getByRole('dialog').getByRole('alert').filter({ hasText: /16/ }).waitFor();
      assert.equal(await nameInput.inputValue(), value);
    }
    await nameInput.clear();
    await nameInput.focus();
    await page.keyboard.insertText(mixedName);
    assert.equal(await nameInput.inputValue(), mixedName);
    await button('保存设备').click();
    await button('管理 ' + mixedName).waitFor();

    const legacyName = 'W'.repeat(64);
    await page.evaluate(({ address, name }) => {
      const key = 'mifipanel.profiles';
      const profiles = JSON.parse(localStorage.getItem(key));
      localStorage.setItem(key, JSON.stringify([...profiles, { address, name }]));
    }, { address: origin + '/legacy-name-api', name: legacyName });
    await page.reload();
    await menu(legacyName, '编辑');
    assert.equal(await nameInput.inputValue(), legacyName);
    const migratedLegacyAddress = origin + '/updated-legacy-api';
    await input('API 地址').fill(migratedLegacyAddress);
    await button('保存设备').click();
    await page.getByRole('dialog').waitFor({ state: 'hidden' });
    await page.getByText(migratedLegacyAddress, { exact: true }).waitFor();
    await page.reload();
    await menu(legacyName, '编辑');
    assert.equal(await nameInput.inputValue(), legacyName);
    await button('取消').click();

    assert.deepEqual(errors, []);
    console.log('Device profiles: save, duplicate, retry, credential isolation, edit, removal, order, default selection and Unicode name limit');
  } finally {
    await browser.close();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
