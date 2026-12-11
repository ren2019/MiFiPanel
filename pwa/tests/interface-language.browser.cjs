const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_PATH ?? 'playwright');
const origin = process.env.PWA_LANGUAGE_ORIGIN ?? 'http://127.0.0.1:4198';

const copy = {
  'zh-CN': {
    management: '管理', sections: '设备管理', password: 'OpenUI 密码', login: '登录并继续', invalid: /密码错误/,
    status: '状态', online: '设备在线', diagnostics: '诊断', live: '实时诊断', settings: '设置',
    connectivity: '热点可达 · 移动网络已连接 · 公网未探测',
    primaryCarrier: '主载波', secondaryCarrier: '辅载波',
    unknownClient: '未知设备', requestFailed: '请求失败 (502)',
    disconnected: '热点可达 · 移动网络未连接 · 公网未探测',
    pause: '暂停', resume: '继续', updateChart: '刷新主图至最新读数', refreshMetrics: '刷新实时指标',
    export: '导出 CSV', confirmation: '导出诊断 CSV', cancel: '取消', devices: '我的设备', switchDevice: '切换到',
  },
  en: {
    management: 'Management', sections: 'Device management', password: 'OpenUI password', login: 'Sign in and continue', invalid: /Incorrect password/,
    status: 'Status', online: 'Device online', diagnostics: 'Diagnostics', live: 'Live diagnostics', settings: 'Settings',
    connectivity: 'Hotspot reachable · Cellular connected · Internet not tested',
    primaryCarrier: 'Primary carrier', secondaryCarrier: 'Secondary carrier',
    unknownClient: 'Unknown device', requestFailed: 'Request failed (502)',
    disconnected: 'Hotspot reachable · Cellular disconnected · Internet not tested',
    pause: 'Pause chart', resume: 'Resume live', updateChart: 'Update chart to the latest readings', refreshMetrics: 'Refresh live metrics',
    export: 'Export CSV', confirmation: 'Export diagnostics CSV', cancel: 'Cancel', devices: 'My devices', switchDevice: 'Switch to',
  },
};

async function checkLayout(page) {
  const overflow = await page.evaluate(() => ({
    page: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    controls: [...document.querySelectorAll('button, a, select')]
      .filter((el) => el.clientWidth && el.getClientRects().length && el.scrollWidth > el.clientWidth + 2)
      .map((el) => el.getAttribute('aria-label') || el.textContent.trim()),
  }));
  assert.deepEqual(overflow, { page: false, controls: [] });
}

async function checkLanguage(browser, width) {
  const context = await browser.newContext({ viewport: { width, height: 840 }, serviceWorkers: 'block' });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(6_000);
    await page.clock.install();
    let wan = true;
    let malformedError = false;
    let deviceReads = 0;
    let loginCount = 0;
    const errors = [];
    const originalDevice = '主热点';
    const backupDevice = '备用热点';
    page.on('pageerror', (error) => errors.push(error.message));
    await page.addInitScript(({ origin, originalDevice, backupDevice }) => {
      if (localStorage.getItem('mifipanel.profiles') === null) {
        localStorage.setItem('mifipanel.profiles', JSON.stringify([
          { address: '/api', name: originalDevice },
          { address: origin + '/backup-api', name: backupDevice },
        ]));
      }
    }, { origin, originalDevice, backupDevice });

    await page.route(/\/(?:api|backup-api)\//, async (route) => {
      const { pathname } = new URL(route.request().url());
      const reading = {
        battery: { capacity: 72 },
        device: { hostname: originalDevice, uptime_secs: 10 },
        wan: { up: wan },
        signal: {
          operator: '测试运营商', network_type: 'NSA', nr5g_action_band: 'n41', nr5g_action_channel: 504990,
          nr5g_pci: 226, nrca: '1,803,2,78,630912,40,0,-88,-11.4,12.5,-69',
        },
      };
      if (pathname.endsWith('/auth/login')) {
        loginCount++;
        const { password } = route.request().postDataJSON();
        if (password !== 'demo') return route.fulfill({ status: 401, json: { ok: false } });
        return route.fulfill({ json: { ok: true, data: { token: 'fixture-tab-token' } } });
      }
      if (pathname.endsWith('/modem/capabilities')) return route.fulfill({
        json: { ok: true, data: { network_modes: [{ value: 'LTE_AND_5G' }], lte_bands: [1], nr_sa_bands: [41, 78] } },
      });
      if (pathname.endsWith('/network/clients')) return route.fulfill({ json: { ok: true, data: [
        { ip: '192.0.2.10' }, { ip: '192.0.2.11', hostname: '未知设备' },
      ] } });
      if (pathname.endsWith('/public/dashboard') || pathname.endsWith('/dashboard')) {
        if (pathname === '/api/public/dashboard') {
          deviceReads++;
          if (malformedError) return route.fulfill({ status: 502, json: {
            ok: false, error: { message: 'Malformed firmware response' },
          } });
        }
        return route.fulfill({ json: { ok: true, data: { ...reading, auth_mode: 'openui' } } });
      }
      throw new Error(pathname);
    });

    const button = (name) => page.getByRole('button', { name, exact: true });
    const link = (name) => page.getByRole('link', { name, exact: true });
    const heading = (name) => page.getByRole('heading', { name, exact: true });
    async function chooseLanguage(locale) {
      await button(locale === 'en' ? 'English' : '简体中文').click();
      await page.waitForFunction((lang) => document.documentElement.lang === lang, locale);
      await page.waitForURL('**/#/language');
    }

    await page.goto(origin + '/#/language');
    assert.equal(await page.locator('html').getAttribute('lang'), 'zh-CN');
    for (const [locale, text] of Object.entries(copy)) {
      // Each language can be applied on the public preference page.
      await chooseLanguage(locale);
      malformedError = true;
      await link(text.status).click();
      await page.getByRole('status').filter({ hasText: text.requestFailed }).waitFor();
      await checkLayout(page);
      malformedError = false;
      await link(text.management).click();
      await page.getByLabel(text.password).fill('wrong');
      await button(text.login).click();
      await page.getByRole('alert').filter({ hasText: text.invalid }).waitFor();
      await checkLayout(page);
      await page.getByLabel(text.password).fill('demo');
      await button(text.login).click();
      await heading(text.sections).waitFor();
      await checkLayout(page);
      await page.locator('main a[href="#/bands"]').click();
      await page.getByText(`NR n41 · ${text.primaryCarrier}`, { exact: true }).waitFor();
      await page.getByText(`NR n78 · ${text.secondaryCarrier}`, { exact: true }).waitFor();
      await checkLayout(page);

      await link(text.status).click();
      await heading(originalDevice).waitFor();
      await page.getByText(text.online, { exact: true }).waitFor();
      await page.locator('.hero-head .eyebrow').filter({ hasText: '测试运营商' }).waitFor();
      await page.locator('.clients li').filter({ hasText: '192.0.2.10' })
        .getByText(text.unknownClient, { exact: true }).waitFor();
      await page.locator('.clients li').filter({ hasText: '192.0.2.11' })
        .getByText('未知设备', { exact: true }).waitFor();
      await checkLayout(page);

      await link(text.diagnostics).click();
      await heading(text.live).waitFor();
      await page.getByText(text.connectivity, { exact: true }).waitFor();
      await button(text.pause).click();
      wan = false;
      await page.clock.runFor(5_100);
      await page.getByText(text.disconnected, { exact: true }).waitFor();
      const pollsBeforeUpdate = deviceReads;
      await button(text.updateChart).click();
      assert.equal(deviceReads, pollsBeforeUpdate, 'updating the paused chart uses existing history');
      await button(text.resume).waitFor();
      await button(text.refreshMetrics).click();
      await button(text.resume).click();
      await button(text.pause).waitFor();
      await checkLayout(page);
      await button(text.export).click();
      const dialog = page.getByRole('dialog', { name: text.confirmation });
      await dialog.waitFor();
      await checkLayout(page);
      await dialog.getByRole('button', { name: text.cancel }).click();
      await dialog.waitFor({ state: 'hidden' });

      await link(text.settings).click();
      await heading(text.settings).waitFor();
      await checkLayout(page);
      const deviceLink = page.locator('main a[href="#/devices"]');
      assert.ok((await deviceLink.innerText()).includes(text.devices));
      await deviceLink.click();
      await heading(text.devices).waitFor();
      await button(`${text.switchDevice} ${backupDevice}`).click();
      await page.waitForURL('**/#/status');
      await heading(backupDevice).waitFor();
      assert.equal(await page.evaluate(() => localStorage.getItem('mifipanel.address')), origin + '/backup-api');
      await page.locator('main a[href="#/devices"]').click();
      await button(`${text.switchDevice} ${originalDevice}`).click();
      await heading(originalDevice).waitFor();

      // A locale change keeps the original tab-only session and selected device.
      await link(text.settings).click();
      await page.locator('main a[href="#/language"]').click();
      const other = locale === 'en' ? 'zh-CN' : 'en';
      const loginsBeforeSwitch = loginCount;
      await chooseLanguage(other);
      await link(copy[other].management).click();
      await heading(copy[other].sections).waitFor();
      assert.equal(loginCount, loginsBeforeSwitch);
      assert.equal(await page.evaluate(() => localStorage.getItem('mifipanel.address')), '/api');

      // Reload retains language. The tab-only session still requires signing in again.
      await page.goto(origin + '/#/language');
      await page.reload();
      await page.waitForFunction((lang) => document.documentElement.lang === lang, other);
      const selected = button(other === 'en' ? 'English' : '简体中文');
      await selected.waitFor();
      assert.equal(await selected.getAttribute('aria-pressed'), 'true');
      await link(copy[other].management).click();
      await page.getByLabel(copy[other].password).waitFor();
      await page.goto(origin + '/#/language');
      wan = true;
    }
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH });
  try {
    for (const width of [320, 390, 1280]) {
      await checkLanguage(browser, width);
      console.log(`PASS zh-CN and en at ${width}px`);
    }
  } finally {
    await browser.close();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
