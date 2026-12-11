const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_PATH ?? 'playwright');
const origin = process.env.PWA09_ORIGIN ?? 'http://127.0.0.1:4199';

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH, headless: true });
  try {
    const context = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    await page.clock.install();
    const calls = [];
    const writes = [];
    let rejectWrite = false;
    let failRead = false;
    let refuseChange = false;
    let plugged = true;
    let control = { available: true, charger_available: true, battery_available: true, charging_stopped: false,
      capacity: 75, battery_status: 'Charging', charge_limit_enabled: true, charge_limit: 85, hysteresis: 5,
      manual_override: false, last_error: null };
    await context.route('**/api/**', async (route) => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      const method = request.method();
      calls.push(`${method} ${path}`);
      if (path.startsWith('/api/device/charge')) assert.equal(request.headers().authorization, 'Bearer fixture');
      const reply = (data) => route.fulfill({ json: { ok: true, data } });
      switch (path) {
        case '/api/public/dashboard':
        case '/api/dashboard':
          return reply({
            ...(path === '/api/dashboard' ? { device: { hostname: 'fixture-u60', uptime_secs: 60 } } : {}),
            battery: { capacity: 75, status: 'Charging' }, thermal_all: { cpu_0: 55 },
          });
        case '/api/network/clients': return reply([]);
        case '/api/device/battery/detail': return reply({});
        case '/api/device/charger':
          return reply({ charger_connect: Number(plugged), direct_power_supply_mode: control.charging_stopped ? 'enable' : 'disable' });
        case '/api/device/charge-control':
          if (method === 'PUT') {
            const update = request.postDataJSON();
            writes.push(update);
            if (rejectWrite) return route.fulfill({ status: 503, json: { ok: false, error: 'fixture rejection' } });
            if (!refuseChange) {
              const effective = { ...control, ...update };
              const stopped = update.charging_stopped ?? (effective.charge_limit_enabled && control.capacity >= effective.charge_limit);
              control = { ...control, ...update, charging_stopped: stopped, manual_override: update.charging_stopped === true,
                battery_status: stopped ? 'Not charging' : 'Charging' };
            }
            return reply(control);
          }
          if (failRead) return reply({ ...control, charge_limit: 42 });
          return reply(control);
        default: throw new Error(path);
      }
    });

    const reads = () => calls.filter((call) => call.startsWith('GET /api/device/charge'));
    const seen = (text) => page.getByText(text, { exact: true }).waitFor();
    const button = (name) => page.getByRole('button', { name, exact: true });
    async function confirm(name, accept = true, expected) {
      page.once('dialog', (dialog) => accept ? dialog.accept() : dialog.dismiss());
      const count = writes.length;
      await button(name).click();
      if (expected) await seen(expected);
      assert.equal(writes.length, count + Number(accept));
    }

    await page.goto(origin + '/#/health');
    await page.getByRole('heading', { name: '设备健康' }).waitFor();
    assert.equal(await page.getByRole('link', { name: '充电控制' }).count(), 0);
    assert.deepEqual(reads(), []);
    await page.goto(origin + '/#/charge');
    await page.getByRole('heading', { name: '充电控制' }).waitFor();
    assert.equal(await page.getByRole('button', { name: '停止充电' }).count(), 0);
    assert.deepEqual(reads(), []);

    await page.addInitScript(() => localStorage.setItem('mifipanel.session:/api', 'fixture'));
    await page.goto(origin + '/#/health');
    await page.reload();
    await page.getByRole('link', { name: '充电控制' }).click();
    await seen('正在充电');
    await seen('已连接');
    await seen('85%');
    assert.equal(reads().length, 2);

    const slider = page.getByRole('slider');
    await slider.focus();
    await slider.press('Home');
    await seen('待应用上限 50%');
    await seen('85%');
    await confirm('应用充电策略', false);
    await confirm('应用充电策略', true, '达到上限，已暂停');
    await seen('设备回读已确认变更');
    assert.deepEqual(writes.at(-1), { charge_limit: 50 });
    assert.ok(reads().length >= 4);

    await slider.focus();
    await slider.press('End');
    await confirm('应用充电策略', true, '100%');
    assert.deepEqual(writes.at(-1), { charge_limit: 100 });
    await confirm('停止充电', true, '手动停止');
    assert.deepEqual(writes.at(-1), { charging_stopped: true });
    await confirm('恢复充电', true, '正在充电');
    assert.deepEqual(writes.at(-1), { charging_stopped: false });

    rejectWrite = true;
    await confirm('停止充电', true, '充电控制提交失败。fixture rejection');
    await seen('正在充电');
    rejectWrite = false;

    refuseChange = true;
    await confirm('停止充电', true, '设备回读未确认本次变更，请核对当前设置');
    await seen('正在充电');
    refuseChange = false;

    failRead = true;
    await confirm('停止充电', true, '未取得提交后的设备回读，请核对当前设置');
    assert.equal(await button('停止充电').isDisabled(), true);
    failRead = false;
    await page.clock.fastForward(15_000);
    await seen('手动停止');

    plugged = false;
    control = { ...control, charging_stopped: false, manual_override: false, battery_status: 'Discharging' };
    await page.clock.fastForward(15_000);
    await seen('电池放电');
    await seen('未连接');
    await seen('未启用');

    // A second client changes policy while a local draft is open.
    await slider.focus();
    await slider.press('Home');
    await seen('待应用上限 50%');
    const beforeConflict = writes.length;
    control = { ...control, charge_limit_enabled: false, charge_limit: 95 };
    await page.clock.fastForward(15_000);
    await seen('已关闭');
    assert.equal(await page.getByRole('checkbox', { name: '启用充电上限' }).isChecked(), false);
    await seen('待应用上限 95%');
    await seen('设备充电策略已更新，请重新编辑。');
    assert.equal(await button('应用充电策略').isDisabled(), true);
    assert.equal(writes.length, beforeConflict);

    await page.getByRole('checkbox', { name: '启用充电上限' }).check();
    await confirm('应用充电策略', true, '95%');
    assert.deepEqual(writes.at(-1), { charge_limit_enabled: true });

    // The same field changing remotely also invalidates the pending value.
    await slider.focus();
    await slider.press('Home');
    control = { ...control, charge_limit: 90 };
    await page.clock.fastForward(15_000);
    await seen('90%');
    await seen('待应用上限 90%');
    await seen('设备充电策略已更新，请重新编辑。');
    assert.equal(await button('应用充电策略').isDisabled(), true);

    // A remote change not yet observed by polling must survive a slider-only write.
    await slider.focus();
    await slider.press('End');
    await seen('待应用上限 100%');
    control = { ...control, charge_limit_enabled: false };
    await confirm('应用充电策略', true, '已关闭');
    await seen('设备回读已确认变更');
    assert.deepEqual(writes.at(-1), { charge_limit: 100 });
    assert.equal(await page.getByRole('checkbox', { name: '启用充电上限' }).isChecked(), false);

    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    const beforeHidden = reads().length;
    await page.clock.fastForward(30_000);
    assert.equal(reads().length, beforeHidden);
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.waitForFunction(() => !document.body.innerText.includes('旧读数'));
    assert.equal(reads().length, beforeHidden + 2);

    await page.getByRole('navigation').getByRole('link', { name: '状态' }).click();
    await page.waitForURL('**/#/status');
    const beforeHome = reads().length;
    await page.clock.fastForward(30_000);
    assert.equal(reads().length, beforeHome);
    assert.equal(writes.length, 9);
    console.log('Charge control Edge journey passed', { writes: writes.length, reads: reads().length, hiddenReads: 0, homeReads: 0 });
  } finally {
    await browser.close();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
