const assert = require('node:assert/strict');
const { mkdtemp, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_PATH ?? 'playwright');

const origin = process.env.PWA_APPEARANCE_ORIGIN ?? 'http://127.0.0.1:4197';
assert.equal(new URL(origin).hostname, '127.0.0.1');
const screenshots = process.env.PWA_APPEARANCE_SCREENSHOTS;
const accents = ['绿色（默认）', '蓝色', '青色', '靛蓝', '橙色', '粉色', '石墨灰'];
const palette = {
  light: ['rgb(24, 121, 78)', 'rgb(138, 94, 4)', 'rgb(171, 59, 56)'],
  dark: ['rgb(114, 215, 163)', 'rgb(243, 195, 105)', 'rgb(255, 164, 158)'],
};

function colorContrast(first, second) {
  const luminance = (rgb) => rgb.map((value) => {
    const normalized = value / 255;
    return normalized <= 0.04045 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
  }).reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0);
  const colors = [luminance(first), luminance(second)].sort((a, b) => b - a);
  return (colors[0] + 0.05) / (colors[1] + 0.05);
}

(async () => {
  const profile = await mkdtemp(join(tmpdir(), 'mifipanel-appearance-'));
  let context;
  let temperature = 38;
  let wan = true;
  const errors = [];
  const report = [];
  const statusContrasts = [];
  async function open() {
    context = await chromium.launchPersistentContext(profile, {
      executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH,
      colorScheme: 'light',
      reducedMotion: 'reduce',
      viewport: { width: 390, height: 844 },
      serviceWorkers: 'block',
    });
    context.setDefaultTimeout(7000);
    await context.route('**/*', (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      const endpoint = url.pathname.replace(/^\/(?:api|backup-api)\//, '');
      if (endpoint === url.pathname) return route.continue();
      const success = (data) => route.fulfill({ json: { ok: true, data } });
      if (endpoint === 'auth/login') return success({ token: 'fixture-token' });
      if (endpoint === 'network/clients') return success([]);
      if (endpoint === 'public/dashboard' || endpoint === 'dashboard') return success({
        auth_mode: 'openui',
        device: { hostname: url.pathname.startsWith('/backup-api/') ? '备机' : '主机', uptime_secs: 10 },
        battery: { percent: 76, charging: false, temperature_c: temperature },
        signal: { rsrp: -81, rsrq: -12, sinr: 22.4, network_type: '5G SA' },
        data_usage: { rx_bytes: 1024 ** 3, tx_bytes: 1024 ** 3, limit_bytes: 50 * 1024 ** 3 },
        wan_up: wan,
      });
      throw new Error(`Unexpected fixture request ${url.pathname}`);
    });
    const page = context.pages()[0];
    page.on('pageerror', (error) => errors.push(error.message));
    return page;
  }

  try {
    let page = await open();
    const link = (name) => page.getByRole('link', { name, exact: true });
    const button = (name) => page.getByRole('button', { name, exact: true });
    const radio = (name) => page.getByRole('radio', { name, exact: true });
    const nav = (name) => page.getByRole('navigation', { name: '主导航' }).getByRole('link', { name, exact: true });
    const computed = (locator, property) => locator.evaluate((element, key) => getComputedStyle(element).getPropertyValue(key), property);
    const rgb = (locator, property) => locator.evaluate((element, key) => {
      const canvas = document.createElement('canvas').getContext('2d');
      canvas.fillStyle = getComputedStyle(element).getPropertyValue(key);
      canvas.fillRect(0, 0, 1, 1);
      return [...canvas.getImageData(0, 0, 1, 1).data].slice(0, 3);
    }, property);
    async function assertTheme(scheme) {
      await page.waitForFunction((value) => document.documentElement.dataset.theme === value, scheme);
      assert.equal(await computed(page.locator('html'), 'color-scheme'), scheme);
      assert.equal(await page.locator('meta[name="theme-color"]').getAttribute('content'), scheme === 'dark' ? '#1a1a1e' : '#f4f4f6');
    }
    async function appearance() {
      await nav('设置').click();
      await link('外观').click();
      await page.getByRole('heading', { name: '外观', exact: true }).waitFor();
    }
    async function login() {
      await nav('管理').click();
      await page.getByLabel('OpenUI 密码').fill('demo');
      await button('登录并继续').click();
      await page.getByRole('heading', { name: '设备管理' }).waitFor();
    }
    async function statusColors() {
      await nav('状态').click();
      await page.getByText('设备在线', { exact: true }).waitFor();
      return Promise.all([
        computed(page.locator('.ring-value'), 'stroke'),
        computed(page.locator('.signal-bars i.on').first(), 'background-color'),
        computed(page.locator('.progress-fill'), 'background-color'),
      ]);
    }
    async function diagnosticColors() {
      await nav('诊断').click();
      await button('刷新实时指标').click();
      await page.locator('.diag-reading strong[data-tone="good"]').waitFor();
      return Promise.all([
        computed(page.locator('.diag-main .diag-series').first(), 'stroke'),
        ...['good', 'fair', 'poor'].map((tone) => computed(page.locator(`.diag-main .diag-zone[data-tone="${tone}"]`), 'fill')),
      ]);
    }

    await page.goto(origin + '/#/settings');
    assert.equal(await button('退出当前设备登录').count(), 0);
    await appearance();
    assert.equal(await radio('跟随系统').isChecked(), true);
    assert.equal(await radio('绿色（默认）').isChecked(), true);
    await assertTheme('light');

    const second = await context.newPage();
    second.on('pageerror', (error) => errors.push(error.message));
    await second.goto(origin + '/#/appearance');
    await second.getByRole('radio', { name: '跟随系统' }).waitFor();
    await radio('深色').check();
    await second.getByRole('radio', { name: '蓝色', exact: true }).check();
    await page.locator('input[name="appearance-accent"][value="blue"]:checked').waitFor();
    await second.locator('input[name="appearance-mode"][value="dark"]:checked').waitFor();
    await second.reload();
    assert.equal(await second.getByRole('radio', { name: '蓝色', exact: true }).isChecked(), true);
    assert.equal(await second.getByRole('radio', { name: '深色', exact: true }).isChecked(), true);
    await second.close();
    await radio('绿色（默认）').check();
    await radio('跟随系统').check();

    await page.emulateMedia({ colorScheme: 'dark' });
    await assertTheme('dark');
    await radio('浅色').check();
    await assertTheme('light');
    await page.emulateMedia({ colorScheme: 'light' });
    await page.emulateMedia({ colorScheme: 'dark' });
    await assertTheme('light');
    await radio('跟随系统').check();
    await assertTheme('dark');
    await page.emulateMedia({ colorScheme: 'light' });
    await assertTheme('light');
    await login();

    for (const [scheme, mode] of [['light', '浅色'], ['dark', '深色']]) {
      await appearance();
      await radio(mode).check();
      await page.emulateMedia({ colorScheme: scheme === 'light' ? 'dark' : 'light' });
      await assertTheme(scheme);
      const status = await statusColors();
      const diagnostic = await diagnosticColors();
      assert.deepEqual(status, Array(3).fill(palette[scheme][0]));
      assert.deepEqual(diagnostic.slice(1), palette[scheme]);
      const primaries = new Set();
      for (const accent of accents) {
        await appearance();
        await radio(accent).check();
        assert.equal(await radio(mode).isChecked(), true);
        await assertTheme(scheme);

        const choice = radio(accent).locator('..');
        const primary = await computed(choice, 'border-color');
        primaries.add(primary);
        const logo = page.getByRole('img', { name: 'MiFiPanel 标志预览' });
        assert.equal(await computed(logo, 'background-color'), primary);
        assert.match(await logo.evaluate((element) => getComputedStyle(element, '::before').maskImage), /mifipanel-v1-mark\.svg/);
        assert.equal(await radio(accent).isChecked(), true);
        assert.ok(await choice.evaluate((element) => {
          const input = element.querySelector('input').getBoundingClientRect();
          const label = element.lastElementChild.getBoundingClientRect();
          return input.right < label.left && label.right <= element.getBoundingClientRect().right;
        }));
        await page.keyboard.press('Tab');
        await radio(accent).focus();
        assert.equal(await computed(choice, 'outline-style'), 'solid');
        assert.equal(await computed(choice, 'outline-color'), primary);
        assert.ok(colorContrast(await rgb(choice, 'outline-color'), await rgb(choice.locator('xpath=../..'), 'background-color')) >= 3);
        assert.ok(colorContrast(await rgb(choice, 'color'), await rgb(choice, 'background-color')) >= 4.5);
        const current = nav('设置');
        assert.equal(await current.getAttribute('aria-current'), 'page');
        const navBackground = await rgb(current, 'background-color');
        const navContrast = colorContrast(await rgb(current, 'color'), navBackground);
        assert.ok(navContrast >= 4.5, `${scheme} ${accent} navigation contrast ${navContrast}`);
        assert.equal(await computed(current.locator('svg'), 'color'), primary);
        assert.ok(colorContrast(await rgb(current.locator('svg'), 'color'), navBackground) >= 3);
        if (screenshots && accent === '粉色') {
          await page.screenshot({ path: join(screenshots, `appearance-${scheme}.png`) });
        }

        assert.deepEqual(await statusColors(), status);
        assert.deepEqual(await diagnosticColors(), diagnostic);
        report.push({ scheme, accent, primary, navContrast });
      }
      assert.equal(primaries.size, accents.length);

      await nav('状态').click();
      const online = page.getByText('设备在线', { exact: true });
      assert.equal(await computed(online, 'color'), palette[scheme][0]);
      for (const [reading, tone, message, index] of [
        [47, 'fair', /电池温度过高/, 1],
        [51, 'poor', /电池温度严重过高/, 2],
        [38, 'good', /电池温度已恢复正常/, 0],
      ]) {
        await nav('诊断').click();
        temperature = reading;
        wan = reading !== 51;
        await button('刷新实时指标').click();
        const connectivity = page.getByText(wan ? '移动网络已连接' : '移动网络未连接', { exact: true });
        await connectivity.waitFor();
        assert.equal(await computed(connectivity, 'color'), palette[scheme][wan ? 0 : 2]);
        await page.locator('.diag-metric').filter({ hasText: '电池温度' }).click();
        const metric = page.locator(`.diag-reading strong[data-tone="${tone}"]`);
        await metric.waitFor();
        assert.match(await metric.innerText(), new RegExp(String(reading)));
        assert.equal(await computed(metric, 'color'), palette[scheme][index]);
        const label = page.locator('.diag-main').getByText(['正常', '需要注意', '异常'][index], { exact: true });
        assert.equal(await computed(label, 'color'), palette[scheme][index]);
        await nav('状态').click();
        const warning = page.getByRole('status').filter({ hasText: message });
        await warning.waitFor();
        assert.equal(await computed(warning, 'color'), palette[scheme][index]);
        assert.equal(await warning.locator('svg').count(), 1);
        const { foreground, background } = await warning.evaluate((element) => {
          const canvas = document.createElement('canvas').getContext('2d');
          const backgrounds = [];
          for (let layer = element; layer; layer = layer.parentElement) {
            backgrounds.push(getComputedStyle(layer).backgroundColor);
          }
          for (const color of backgrounds.reverse()) {
            canvas.fillStyle = color;
            canvas.fillRect(0, 0, 1, 1);
          }
          const background = [...canvas.getImageData(0, 0, 1, 1).data].slice(0, 3);
          canvas.fillStyle = getComputedStyle(element).color;
          canvas.fillRect(0, 0, 1, 1);
          const foreground = [...canvas.getImageData(0, 0, 1, 1).data].slice(0, 3);
          return { foreground, background };
        });
        const contrast = colorContrast(foreground, background);
        assert.ok(contrast >= 4.5, `${scheme} ${tone} status contrast ${contrast}`);
        statusContrasts.push({ scheme, tone, contrast });
      }
    }

    await appearance();
    await radio('橙色').check();
    await radio('绿色（默认）').check();
    assert.equal(await radio('深色').isChecked(), true);
    await radio('粉色').check();
    await nav('设置').click();
    await page.getByRole('link', { name: /我的设备/ }).click();
    await button('添加设备').click();
    await page.getByLabel('API 地址').fill(origin + '/backup-api');
    await page.getByLabel('设备名称（可选）').fill('备用热点');
    await button('保存设备').click();
    await button('切换到 备用热点').click();
    await page.getByRole('heading', { name: '备用热点' }).waitFor();
    await appearance();
    assert.equal(await radio('粉色').isChecked(), true);
    await assertTheme('dark');
    await login();
    await nav('设置').click();
    await button('退出当前设备登录').click();
    await appearance();
    assert.equal(await radio('粉色').isChecked(), true);
    assert.equal(await radio('深色').isChecked(), true);
    await assertTheme('dark');
    const loginColors = new Set();
    for (const [scheme, mode] of [['light', '浅色'], ['dark', '深色']]) {
      await radio(mode).check();
      for (const accent of accents) {
        await radio(accent).check();
        await nav('管理').click();
        const primaryButton = button('登录并继续');
        const background = await rgb(primaryButton, 'background-color');
        const contrast = colorContrast(await rgb(primaryButton, 'color'), background);
        assert.ok(contrast >= 4.5, `${scheme} ${accent} button contrast ${contrast}`);
        loginColors.add(background.join(','));
        report.find((entry) => entry.scheme === scheme && entry.accent === accent).buttonContrast = contrast;
        await appearance();
      }
    }
    assert.ok(loginColors.size >= accents.length);
    await radio('粉色').check();
    await page.reload();
    assert.equal(await radio('粉色').isChecked(), true);
    assert.equal(await radio('深色').isChecked(), true);
    await assertTheme('dark');

    await context.close();
    page = await open();
    await page.goto(origin + '/#/settings');
    await appearance();
    assert.equal(await radio('粉色').isChecked(), true);
    assert.equal(await radio('深色').isChecked(), true);
    await assertTheme('dark');
    await radio('跟随系统').check();
    await assertTheme('light');
    await page.emulateMedia({ colorScheme: 'dark' });
    await assertTheme('dark');

    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ presets: report, statuses: palette, statusContrasts, sharedTabs: true, deviceSwitch: true, logout: true, reload: true, browserReopen: true, errors }, null, 2));
  } finally {
    await context?.close();
    await rm(profile, { recursive: true, force: true });
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
