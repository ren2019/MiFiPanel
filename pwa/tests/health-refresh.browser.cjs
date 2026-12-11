const assert = require('node:assert/strict');
// Run against a local PWA build with Playwright and Chromium installed.
const { chromium } = require(process.env.PLAYWRIGHT_PATH ?? 'playwright');
const origin = process.env.PWA05_ORIGIN ?? 'http://127.0.0.1:4173';
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH, headless: true });
  try {
    const context = await browser.newContext({ serviceWorkers: 'block' });
    const page = await context.newPage();
    await page.addInitScript(() => localStorage.setItem('mifipanel.session:/api', 'fixture-token'));
    await page.clock.install({ time: new Date('2026-12-10T00:00:00Z') });
    await page.clock.pauseAt(new Date('2026-12-10T00:00:01Z'));
    const counts = { dashboard: 0, battery: 0, thermal: 0 };
    let battery = { capacity: 75, status: 'Discharging', temperature: 410 };
    let probes = { cpu_0: 60, modem: 34.3, modem_supported: true, source: { sampled_at_ms: Date.parse('2026-12-10T00:00:01Z'), age_ms: 0, ttl_ms: 10_000, stale: false } };
    let details = { charge_type: 'Fast', time_to_empty_secs: 3600 };
    let failed = false;
    let detailsFailed = false;
    let releaseBattery;
    let holdBattery = false;
    await page.addInitScript(() => {
      const base = window.fetch;
      window.lateBatteryAborts = 0;
      window.fetch = (input, options) => {
        if (String(input).endsWith('/device/battery/detail')) {
          options.signal.addEventListener('abort', () => { window.lateBatteryAborts += 1; });
        }
        return base(input, options);
      };
    });
    await page.route('**/api/**', async (route) => {
      const path = new URL(route.request().url()).pathname;
      switch (path) {
        case '/api/dashboard':
          counts.dashboard++;
          if (failed) return route.fulfill({ status: 503, json: { ok: false, error: 'fixture offline' } });
          return route.fulfill({ json: { ok: true, data: {
            device: { hostname: 'fixture-u60', uptime_secs: 60 }, battery, thermal: { cpuss_temp: 70 },
          } } });
        case '/api/network/clients': return route.fulfill({ json: { ok: true, data: [] } });
        case '/api/device/thermal/all':
          counts.thermal++;
          if (detailsFailed) return route.fulfill({ status: 503, json: { ok: false, error: 'fixture probes unavailable' } });
          return route.fulfill({ json: { ok: true, data: probes } });
        case '/api/device/battery/detail':
          counts.battery++;
          if (detailsFailed) return route.fulfill({ status: 503, json: { ok: false, error: 'fixture battery unavailable' } });
          if (holdBattery) await new Promise((resolve) => { releaseBattery = resolve; });
          return route.fulfill({ json: { ok: true, data: details } }).catch(() => {});
        default: throw new Error(path);
      }
    });
    await page.goto(origin + '/#/health');
    await page.clock.runFor(1);
    const stat = (label) => page.locator('.stat').filter({ has: page.getByText(label, { exact: true }) }).locator('.stat-value');
    async function waitFor(label, expected) {
      for (let attempt = 0; attempt < 80; attempt += 1) {
        const locator = stat(label);
        if (await locator.count() && await locator.innerText() === expected) return;
        await new Promise((resolve) => setTimeout(resolve, 20));
        await page.clock.runFor(2);
      }
      assert.equal(await stat(label).innerText(), expected);
    }
    const snapshot = async () => ({ calls: { ...counts }, capacity: await stat('电量').innerText(), modem: await stat('基带温度').innerText(), probe: await stat('CPU 0').innerText(), chargeType: await stat('充电类型').innerText(), lifetime: await stat('预计续航').innerText() });
    await waitFor('基带温度', '34.3°C');
    await waitFor('充电类型', '快充');
    assert.equal(await page.getByText(/^电池详情接收于 /).count(), 1);
    assert.equal(await page.getByText(/^温度探头接收于 /).count(), 1);
    const initial = await snapshot();
    assert.deepEqual(initial.calls, { dashboard: 1, battery: 1, thermal: 1 });

    battery = { capacity: 74, status: 'Not charging', temperature: 420 };
    probes = { ...probes, modem: 65, cpu_0: 80 };
    details = { charge_type: 'None', time_to_empty_secs: 1800 };
    await page.clock.runFor(15_000);
    await waitFor('电量', '74%');
    await waitFor('基带温度', '65.0°C');
    await waitFor('充电类型', '无');
    const refreshed = await snapshot();
    assert.deepEqual(refreshed.calls, { dashboard: 2, battery: 2, thermal: 2 });
    assert.equal(refreshed.probe, '80.0°C');
    assert.equal(refreshed.lifetime, '30 分钟');

    detailsFailed = true;
    await page.clock.runFor(15_000);
    await waitFor('基带温度', '65.0°C · 旧读数');
    await waitFor('充电类型', '无 · 旧读数');
    const failureText = page.getByText(/电池详情读取失败。fixture battery unavailable/);
    for (let i = 0; !(await failureText.count()) && i < 80; i++) {
      await new Promise((resolve) => setTimeout(resolve, 20));
      await page.clock.runFor(2);
    }
    assert.equal(await failureText.count(), 1);
    assert.equal(await page.getByText(/温度探头读取失败。fixture probes unavailable/).count(), 1);
    const sourceFailure = await snapshot();
    assert.equal(sourceFailure.capacity, '74%');
    assert.equal(sourceFailure.probe, '80.0°C · 旧读数');

    failed = true;
    await page.clock.runFor(15_000);
    await waitFor('电量', '74% · 旧读数');
    const dashboardFailure = await snapshot();
    assert.equal(dashboardFailure.modem, '65.0°C · 旧读数');
    assert.equal(dashboardFailure.lifetime, '30 分钟 · 旧读数');
    assert.deepEqual(dashboardFailure.calls, { dashboard: 4, battery: 3, thermal: 3 });

    failed = false;
    detailsFailed = false;
    probes = { ...probes, modem: 41, cpu_0: 72 };
    details = { charge_type: 'Standard', time_to_empty_secs: 7200 };
    await page.clock.runFor(15_000);
    await waitFor('电量', '74%');
    await waitFor('基带温度', '41.0°C');
    await waitFor('充电类型', '标准充电');
    assert.equal(await page.getByText(/电池详情读取失败|温度探头读取失败/).count(), 0);
    const recovered = await snapshot();
    assert.deepEqual(recovered.calls, { dashboard: 5, battery: 4, thermal: 4 });

    holdBattery = true;
    const batteryAborted = await page.evaluate(() => window.lateBatteryAborts);
    await page.clock.runFor(15_000);
    await waitFor('充电类型', '标准充电 · 旧读数');
    for (let i = 0; !releaseBattery && i < 80; i++) {
      await new Promise((resolve) => setTimeout(resolve, 20));
      await page.clock.runFor(2);
    }
    assert.equal(typeof releaseBattery, 'function');
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    assert(await page.evaluate(() => window.lateBatteryAborts) > batteryAborted);
    details = { charge_type: 'Fast' };
    releaseBattery();
    const beforeHidden = { ...counts };
    await page.clock.runFor(45_000);
    assert.deepEqual(counts, beforeHidden);
    await waitFor('充电类型', '标准充电 · 旧读数');

    holdBattery = false;
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await waitFor('充电类型', '快充');
    await page.getByRole('link', { name: '返回' }).click();
    const left = { ...counts };
    await page.clock.runFor(30_000);
    assert.equal(counts.battery, left.battery);
    assert.equal(counts.thermal, left.thermal);
    assert(counts.dashboard > left.dashboard);
    console.log(JSON.stringify({ initial, refreshed, sourceFailure, dashboardFailure, recovered, beforeHidden, afterStatus: counts }, null, 2));
    console.log('PASS refreshed supplements, independent stale/error state, dashboard failures, recovery, cancellation on hide and no home supplemental polls');
  } finally { await browser.close(); }
})().catch((error) => { console.error(error); process.exitCode = 1; });
