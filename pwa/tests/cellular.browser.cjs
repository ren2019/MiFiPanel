const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_PATH ?? 'playwright');

const origin = process.env.PWA10_ORIGIN ?? 'http://127.0.0.1:4210';
const modes = ['WL_AND_5G', 'LTE_AND_5G', 'Only_5G', 'WCDMA_AND_LTE', 'Only_LTE', 'Only_WCDMA'];
const served = {
  net_select: 'WL_AND_5G', network_type: 'NSA',
  nr5g_action_band: 'n41', nr5g_action_channel: 504990, nr5g_pci: 226,
  nrca: '1,803,2,78,630912,40,0,-88,-11.4,12.5,-69',
  wan_active_band: 'B1', wan_active_channel: 300, lte_pci: 314,
  lte_band_lock: '0', nr5g_sa_band_lock: '', nr5g_nsa_band_lock: '',
  lock_nr_cell: '0,0,0', lock_lte_cell: '0,0',
};

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH, headless: true });
  try {
    const page = await browser.newPage({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } });
    page.setDefaultTimeout(4_000);
    const writes = [];
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    let stamp = Date.now();
    let signalStale = false;
    let earlierSignal;
    let offline = false;
    let interruptWrite = false;
    let failCapabilities = false;
    let activeModes = modes;
    let race;
    let readSignal = () => served;
    const dashboard = (signal) => ({
      device: { hostname: 'fixture-u60', uptime_secs: 60 }, signal, sources: { signal: {
        sampled_at_ms: signalStale ? stamp : ++stamp,
        age_ms: signalStale ? 2000 : 0,
        ttl_ms: 1000,
        stale: signalStale,
      } },
    });
    await page.addInitScript(() => localStorage.setItem('mifipanel.session:/api', 'fixture-token'));
    const success = (route, data) => route.fulfill({ json: { ok: true, data } });
    await page.route('**/api/**', async (route) => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      assert.equal(request.headers().authorization, 'Bearer fixture-token');
      if (path === '/api/dashboard') {
        if (race?.holdNextRead) {
          race.holdNextRead = false;
          const sampledDuringWrite = dashboard({ ...served, lte_band_lock: '0', nr5g_sa_band_lock: '', nr5g_nsa_band_lock: '' });
          return new Promise((resolve) => { race.releaseOldRead = () => success(route, sampledDuringWrite).then(resolve); });
        }
        if (race?.holdAuthoritative) {
          race.holdAuthoritative = false;
          return new Promise((resolve) => { race.releaseAuthoritative = () => success(route, dashboard(readSignal())).then(resolve); });
        }
        if (offline) return route.abort();
        const reading = dashboard(earlierSignal ?? readSignal());
        earlierSignal = undefined;
        return success(route, reading);
      }
      if (path === '/api/network/clients') return success(route, []);
      if (path === '/api/modem/capabilities') {
        if (failCapabilities) return route.fulfill({ status: 503, json: { ok: false, error: 'fixture capability failure' } });
        return success(route, {
          network_modes: activeModes.map((value) => ({ value })), lte_bands: [1, 71], nr_sa_bands: [41, 78],
        });
      }
      const body = request.postDataJSON();
      writes.push({ path, method: request.method(), body });
      if (path === '/api/cell/band/reset' && race) {
        return new Promise((resolve) => { race.finishWrite = () => route.abort().then(resolve); });
      }
      switch (path) {
        case '/api/modem/network-mode':
          if (body.net_select === 'Only_5G') earlierSignal = { ...served };
          served.net_select = body.net_select;
          break;
        case '/api/cell/band/lte': served.lte_band_lock = '0x' + BigInt(body.lte_band_mask).toString(16); break;
        case '/api/cell/band/nr': served.nr5g_sa_band_lock = body.nr5g_band; break;
        case '/api/cell/band/reset': served.lte_band_lock = '0'; served.nr5g_sa_band_lock = ''; break;
        case '/api/cell/lock/lte': served.lock_lte_cell = [body.lock_lte_pci, body.lock_lte_earfcn].join(','); break;
        case '/api/cell/lock/nr': served.lock_nr_cell = [body.lock_nr_pci, body.lock_nr_earfcn, body.lock_nr_cell_band].join(','); break;
        default: throw new Error(path);
      }
      if (interruptWrite) {
        interruptWrite = false;
        offline = true;
        return route.abort();
      }
      return success(route, {});
    });

    const button = (name) => page.getByRole('button', { name, exact: true });
    const card = (title) => page.locator('section.card').filter({ has: page.getByText(title, { exact: true }) });
    const mode = page.getByLabel('待应用模式');
    const refreshed = () => page.getByText(/设备已回读「.*」的目标配置/).waitFor();
    async function confirm(locator, count = 1, accept = true) {
      const before = writes.length;
      const dialog = page.waitForEvent('dialog');
      const clicked = locator.click();
      const prompt = await dialog;
      if (accept) await prompt.accept();
      else await prompt.dismiss();
      await clicked;
      if (count) await page.waitForFunction(() => Array.from(document.querySelectorAll('[role=status]'))
        .some((status) => /已回读|结果未知/.test(status.textContent)));
      assert.equal(writes.length - before, count);
    }

    await page.goto(origin + '/#/management');
    await page.getByRole('link', { name: /蜂窝模式与锁定/ }).click();
    await mode.locator('option[value="Only_5G"]').waitFor({ state: 'attached' });
    assert.deepEqual((await mode.locator('option').evaluateAll((options) => options.map((option) => option.value))).slice(1), modes);
    assert.equal(await mode.inputValue(), '');
    for (const value of ['LTE_AND_5G', 'WCDMA_AND_LTE', 'Only_WCDMA', 'WL_AND_5G']) {
      await mode.selectOption(value);
      await confirm(button('应用网络模式'));
      assert.equal(writes.at(-1).body.net_select, value);
      assert.equal(await button('应用 NR 频段').isDisabled(), true);
    }
    await mode.selectOption('Only_5G');
    assert.equal(await button('应用 NR 频段').isDisabled(), true);
    assert.equal(writes.length, 4);
    await confirm(button('应用网络模式'), 0, false);
    await confirm(button('应用网络模式'));
    assert.deepEqual(writes.at(-1), { path: '/api/modem/network-mode', method: 'PUT', body: { net_select: 'Only_5G' } });

    assert.equal(await card('NR 频段锁定').getByRole('checkbox', { name: 'n41', exact: true }).isDisabled(), true);
    assert.equal(writes.length, 5, 'preferred SA while serving NSA must emit zero band writes');
    const config = card('设备回读的配置');
    await config.getByText('5G SA', { exact: true }).waitFor();
    assert.equal(await mode.isDisabled(), false, 'newer standalone readback should enable controls');
    signalStale = true;
    // A central refresh alone leaves the standalone readback in memory.
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await page.getByText('等待新的蜂窝网络读数，变更暂不可用。', { exact: true }).waitFor();
    assert.equal(await mode.isDisabled(), true);
    assert.equal(await button('解除频段锁定').isDisabled(), true);
    await config.getByText(/旧读数/).waitFor();
    assert.equal(writes.length, 5);
    signalStale = false;
    served.network_type = 'SA';
    await button('重新读取').click();
    await card('NR 频段锁定').getByRole('checkbox', { name: 'n41', exact: true }).check();
    await confirm(button('应用 NR 频段'));
    assert.deepEqual(writes.at(-1), { path: '/api/cell/band/nr', method: 'POST', body: { nr5g_type: 'SA', nr5g_band: '41' } });
    await card('NR 频段锁定').getByRole('checkbox', { name: 'n78', exact: true }).check();
    await confirm(button('应用 NR 频段'));
    assert.equal(writes.at(-1).body.nr5g_band, '41,78');

    await card('LTE 频段锁定').getByRole('checkbox', { name: 'B1', exact: true }).check();
    await card('LTE 频段锁定').getByRole('checkbox', { name: 'B71', exact: true }).check();
    await confirm(button('应用 LTE 频段'));
    await page.getByText('设备已回读「锁定 LTE 频段 B1、B71」的目标配置。', { exact: true }).waitFor();
    assert.equal(writes.at(-1).body.lte_band_mask, '1180591620717411303425');

    await page.getByText('上行已配置', { exact: true }).waitFor();
    await confirm(page.locator('.cellular-carriers li').filter({ hasText: 'NR n41' }).getByRole('button'));
    assert.equal(served.lock_nr_cell, '226,504990,41');
    const manual = card('手动锁定 LTE 小区');
    await manual.getByLabel('PCI').fill('0');
    await manual.getByLabel('EARFCN').fill('300');
    await confirm(button('应用手动 LTE 小区'));
    assert.equal(served.lock_lte_cell, '0,300');
    await confirm(button('解除 LTE 小区锁定'));
    assert.equal(served.lock_lte_cell, '0,0');
    assert.equal(served.lock_nr_cell, '226,504990,41');
    assert.equal(served.nr5g_sa_band_lock, '41,78');
    await confirm(button('解除频段锁定'));
    assert.equal(served.nr5g_sa_band_lock, '');
    assert.equal(served.lock_nr_cell, '226,504990,41');
    await confirm(button('解除 NR 小区锁定'));
    assert.equal(served.lock_nr_cell, '0,0,0');

    // Hold a matching read sampled during the write. A later, authoritative
    // read first lacks all lock fields, then reports that the lock still exists.
    served.lte_band_lock = '1';
    await button('重新读取').click();
    await card('设备回读的配置').getByText('B1', { exact: true }).waitFor();
    race = { holdNextRead: true };
    const raceStart = writes.length;
    const dialog = page.waitForEvent('dialog');
    const clicked = button('解除频段锁定').click();
    await (await dialog).accept();
    await clicked;
    async function until(predicate) {
      for (let index = 0; index < 100 && !predicate(); index++) await new Promise((resolve) => setTimeout(resolve, 25));
      assert.ok(predicate(), 'timed out waiting for a routed request');
    }
    await until(() => race.finishWrite);
    await button('重新读取').click();
    await until(() => race.releaseOldRead);
    readSignal = () => ({ ...served, lte_band_lock: undefined, nr5g_sa_band_lock: undefined, nr5g_nsa_band_lock: undefined });
    race.holdAuthoritative = true;
    await race.finishWrite();
    await page.getByText(/结果未知/).waitFor();
    await race.releaseOldRead();
    await until(() => race.releaseAuthoritative);
    assert.equal(await page.getByText('设备已回读「解除频段锁定」的目标配置。', { exact: true }).count(), 0);
    assert.equal(await button('解除频段锁定').isDisabled(), true);
    await race.releaseAuthoritative();
    await page.getByText(/新读数缺少目标配置字段/).waitFor();
    assert.equal(await button('解除频段锁定').isDisabled(), true);
    readSignal = () => served;
    await button('重新读取').click();
    await page.getByText('设备新读数尚未确认「解除频段锁定」的目标配置。', { exact: true }).waitFor();
    assert.equal(writes.length - raceStart, 1, 'readback and recovery send no mutation');
    race = undefined;

    await mode.selectOption('Only_LTE');
    interruptWrite = true;
    await confirm(button('应用网络模式'));
    await page.getByText(/管理连接不可用/).waitFor();
    assert.equal(await button('应用网络模式').isDisabled(), true);
    offline = false;
    await button('重新读取').click();
    await refreshed();
    assert.equal(await mode.inputValue(), 'Only_LTE');

    failCapabilities = true;
    await button('重新读取').click();
    await page.getByRole('alert').getByText(/固件能力读取失败/).waitFor();
    const before = writes.length;
    assert.equal(await mode.isDisabled(), true);
    assert.equal(await button('解除频段锁定').isDisabled(), true);
    assert.equal(await page.getByRole('button', { name: '锁定当前小区' }).first().isDisabled(), true);
    await card('设备回读的配置').getByText('仅 4G', { exact: true }).waitFor();
    failCapabilities = false;
    activeModes = ['Only_LTE'];
    await button('重新读取').click();
    await mode.locator('option[value="Only_LTE"]').waitFor({ state: 'attached' });
    assert.equal(await mode.locator('option[value="Only_5G"]').count(), 0);
    assert.equal(writes.length, before);

    assert.equal(writes.length, 15);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ confirmedWrites: writes, mobileWidth: 390, clientErrors: errors }));
  } finally {
    await browser.close();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
