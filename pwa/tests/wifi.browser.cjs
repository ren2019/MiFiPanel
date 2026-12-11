// Run against local production builds with Playwright and Chromium or Edge.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_PATH ?? 'playwright');
const origin = process.env.PWA08_ORIGIN ?? 'http://127.0.0.1:4178';
const baseline = process.env.PWA08_BASELINE_ORIGIN;

async function fixture(browser) {
  const context = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  page.setDefaultTimeout(8_000);
  await page.addInitScript(() => localStorage.setItem('mifipanel.session:/api', 'fixture-token'));
  const status = {
    wifi_onoff_supported: true, wifi_onoff: '1', wifi6_supported: true, wifi6_switch: '1', country_code: 'CN',
    radio2_disabled: '0', radio5_disabled: '0', ssid_2g: 'Fixture Two', ssid_5g: 'Fixture Five',
    key_2g: 'fixture-two-secret', key_5g: 'fixture-five-secret',
    has_key_2g: true, has_key_5g: true, hidden_2g: '1', hidden_5g: '0',
    encryption_2g: 'psk3-mixed', encryption_5g: 'psk2', channel_2g: '0', channel_5g: '36',
    htmode_2g: 'HE20', htmode_5g: 'HE80', txpower_2g: '100', txpower_5g: '75',
    bandwidth_options_2g: ['HE20', 'HE40'], bandwidth_options_5g: ['HE20', 'HE40', 'HE80', 'HE160'],
    supported_standards_5g: 'a,n,ac,ax', actual_channel_5g: '40', actual_bw_5g: '40 MHz',
  };
  const traffic = { open: {}, writes: [], outcome: 'ok', offline: false, blockedReads: 0 };
  await page.route('**/api/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    traffic.open[path] = (traffic.open[path] ?? 0) + 1;
    const send = (data) => route.fulfill({ json: { ok: true, data } });
    if (path === '/api/dashboard') {
      return send({ device: { hostname: 'fixture-u60', uptime_secs: 60 }, battery: { capacity: 75 } });
    }
    if (path === '/api/network/clients') return send([]);
    if (path === '/api/wifi/status') {
      if (traffic.offline || traffic.blockedReads > 0) {
        traffic.blockedReads--;
        return route.abort();
      }
      return send(status);
    }
    assert.equal(path, '/api/wifi/settings');
    assert.equal(route.request().method(), 'PUT');
    const body = route.request().postDataJSON();
    traffic.writes.push(body);
    if (traffic.outcome === 'reject') {
      return route.fulfill({ status: 400, json: { ok: false, error: status.key_5g } });
    }
    if (traffic.outcome === 'offline') {
      traffic.offline = true;
      return route.abort();
    }
    Object.assign(status, body);
    if (traffic.outcome === 'lost-response') {
      traffic.blockedReads = 1;
      return route.abort();
    }
    return send({ status: 'ok', changed: true });
  });
  return { context, page, status, traffic };
}

async function verifyPasswordConflict(browser, changeType) {
  const { context, page, status, traffic } = await fixture(browser);
  try {
    await page.goto(origin + '/#/wifi');
    const five = page.locator('.card').filter({ has: page.getByText('5 GHz', { exact: true }) });
    const password = five.getByLabel('密码', { exact: true });
    const review = page.getByRole('button', { name: '审阅 Wi-Fi 更改' });
    const confirm = page.getByRole('button', { name: '确认提交' });
    await password.waitFor();
    const replacesPassword = changeType === 'target';
    if (replacesPassword) await password.fill('fixture-user-intended-new');
    else await page.getByRole('button', { name: /复制 2.4 GHz/ }).click();
    await review.click();
    assert.doesNotMatch(await page.getByLabel('待提交设置').innerText(), /fixture-.*secret|fixture-user-intended-new/);
    if (replacesPassword) status.key_5g = 'fixture-concurrent-target';
    else status.key_2g = 'fixture-concurrent-source';
    await confirm.click();
    await page.getByText(/设备密码已变化或无法核实/).waitFor();
    assert.equal(traffic.writes.length, 0);
    assert.equal(await review.isDisabled(), true);
    await page.getByRole('button', { name: '重新读取' }).click();
    await page.getByText(/现有密码已变化或无法核实/).waitFor();
    assert.equal(await review.isDisabled(), true);
    assert.equal(traffic.writes.length, 0);
    const rebase = page.getByRole('button', { name: '基于最新读数保留草稿' });
    if (!replacesPassword) {
      status.key_2g = '••••••••';
      await page.getByRole('button', { name: '重新读取' }).click();
      await rebase.click();
      assert.equal(await review.isDisabled(), true);
      assert.equal(traffic.writes.length, 0);
      status.key_2g = 'fixture-concurrent-source';
      await page.getByRole('button', { name: '重新读取' }).click();
    }
    await rebase.click();
    assert.equal(await review.isDisabled(), false);
    await review.click();
    assert.doesNotMatch(await page.getByLabel('待提交设置').innerText(), /fixture-concurrent-|fixture-user-intended-new/);
    assert.equal(traffic.writes.length, 0);
    await confirm.click();
    await page.getByText(/设备配置回读一致/).waitFor();
    assert.equal(traffic.writes.length, 1);
    assert.equal(traffic.writes[0].key_5g, replacesPassword ? 'fixture-user-intended-new' : 'fixture-concurrent-source');
    return { credentialChange: changeType, writesOnConflict: 0, writesAfterFreshReview: 1 };
  } finally {
    await context.close();
  }
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH, headless: true });
  try {
    let baselineOpen;
    if (baseline) {
      const base = await fixture(browser);
      await base.page.goto(baseline + '/#/wifi');
      await base.page.getByText('Fixture Five', { exact: true }).waitFor();
      baselineOpen = { ...base.traffic.open };
      await base.context.close();
    }

    const { page, status, traffic } = await fixture(browser);
    await page.goto(origin + '/#/management');
    await page.getByRole('link', { name: /Wi-Fi 管理/ }).click();
    const button = (name) => page.getByRole('button', { name, exact: true });
    const card = (band) => page.locator('.card').filter({ has: page.getByText(band, { exact: true }) });
    const two = card('2.4 GHz');
    const five = card('5 GHz');
    const review = button('审阅 Wi-Fi 更改');
    const confirm = button('确认提交');
    const refresh = button('重新读取');
    const ssid = five.getByLabel('网络名称');
    const password = five.getByLabel('密码', { exact: true });
    await two.getByLabel('网络名称').waitFor();
    const candidateOpen = { ...traffic.open };
    assert.equal(candidateOpen['/api/wifi/status'], 1);
    if (baselineOpen) assert.deepEqual(candidateOpen, baselineOpen);
    assert.equal(await password.inputValue(), '');
    assert.equal(await page.getByText('Wi-Fi 6（只读） · 开启').count(), 1);
    assert.equal(await five.getByText('实际信道或带宽与配置值不同。').count(), 1);
    assert.equal(await two.getByLabel('信道', { exact: true }).locator('option[value="36"]').count(), 0);
    assert.equal(await two.getByLabel('带宽').locator('option[value="HE160"]').count(), 0);

    await ssid.fill('固'.repeat(11));
    assert.equal(await review.isDisabled(), true);
    await ssid.fill('bad;name');
    assert.equal(await review.isDisabled(), true);
    await ssid.fill('Fixture Rename');
    await password.fill('short');
    assert.equal(await review.isDisabled(), true);
    await password.fill('replacement-secret');
    await five.getByLabel('发射功率（%）').fill('101');
    assert.equal(await review.isDisabled(), true);
    await five.getByLabel('发射功率（%）').fill('80');
    await five.getByLabel('信道', { exact: true }).selectOption('52');
    assert.equal(await five.getByText(/DFS 信道启用前/).count(), 1);
    await five.getByLabel('带宽').selectOption('HE40');
    await five.getByLabel('5 GHz 频段开关').uncheck();
    await page.getByLabel('Wi-Fi 总开关').uncheck();
    await review.click();
    assert.equal(await page.getByLabel('待提交设置').getByText('••••••••').count(), 1);
    assert.doesNotMatch(await page.getByLabel('待提交设置').innerText(), /replacement-secret|fixture-five-secret/);
    assert.equal(traffic.writes.length, 0);

    status.ssid_5g = 'Changed outside MiFiPanel';
    await confirm.click();
    await page.getByText('设备设置已变化。请核对最新读数后重新审阅草稿。').waitFor();
    assert.equal(traffic.writes.length, 0);
    assert.equal(await ssid.inputValue(), 'Fixture Rename');
    await button('基于最新读数保留草稿').click();
    await review.click();
    traffic.outcome = 'lost-response';
    await confirm.evaluate((element) => { element.click(); element.click(); });
    await page.getByText('正在等待重新连接并回读设置…').waitFor();
    assert.equal(await review.isDisabled(), true);
    assert.equal(await refresh.isDisabled(), true);
    await page.getByText(/提交响应中断，重新连接后设备配置与提交值一致/).waitFor({ timeout: 8_000 });
    assert.deepEqual(traffic.writes, [{
      wifi_onoff: '0', radio5_disabled: '1', ssid_5g: 'Fixture Rename', key_5g: 'replacement-secret',
      channel_5g: '52', htmode_5g: 'HE40', txpower_5g: '80',
    }]);
    assert.equal(await password.inputValue(), '');

    traffic.outcome = 'reject';
    await two.getByRole('button', { name: /复制 2.4 GHz/ }).click();
    assert.equal(traffic.writes.length, 1);
    await review.click();
    assert.doesNotMatch(await page.getByLabel('待提交设置').innerText(), /fixture-two-secret/);
    await confirm.click();
    await page.getByText(/设备拒绝了 Wi-Fi 设置/).waitFor();
    assert.equal(await page.getByText('replacement-secret').count(), 0);
    assert.equal(await review.isDisabled(), true);
    assert.deepEqual(traffic.writes[1], {
      ssid_5g: 'Fixture Two', key_5g: 'fixture-two-secret', encryption_5g: 'psk3-mixed', hidden_5g: '1',
    });
    await refresh.click();
    await page.getByText('设备读数', { exact: false }).waitFor();
    assert.equal(await ssid.inputValue(), 'Fixture Two');

    traffic.outcome = 'offline';
    await page.clock.install();
    await review.click();
    await confirm.click();
    await page.getByText('正在等待重新连接并回读设置…').waitFor();
    for (const delay of [1100, 2100, 4100, 8100]) {
      await page.clock.runFor(delay);
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    await page.getByText(/尚未核实提交结果/).waitFor();
    assert.equal(traffic.writes.length, 3);
    assert.equal(await review.isDisabled(), true);
    assert.equal(await page.getByRole('link', { name: /设备后台/ }).count(), 1);
    traffic.offline = false;
    await refresh.click();
    await page.getByText(/设备配置仍与提交值不一致/).waitFor();
    assert.equal(await review.isDisabled(), true);
    assert.equal(await ssid.inputValue(), 'Fixture Two');
    await button('基于最新读数保留草稿').click();
    assert.equal(await review.isDisabled(), false);
    assert.equal(traffic.writes.length, 3);
    traffic.outcome = 'ok';
    await review.click();
    await confirm.click();
    await page.getByText('正在等待重新连接并回读设置…').waitFor();
    await page.clock.runFor(1_500);
    await page.getByText(/设备配置回读一致/).waitFor();
    assert.equal(traffic.writes.length, 4);
    assert.deepEqual(traffic.writes[3], traffic.writes[1]);

    status.wifi_onoff_supported = false;
    status.wifi6_supported = false;
    status.radio2_disabled = '';
    status.htmode_2g = '';
    status.has_key_2g = false;
    status.key_2g = '';
    await refresh.click();
    await page.getByText('Wi-Fi 6（只读） · 设备未报告').waitFor();
    assert.equal(await page.getByLabel('Wi-Fi 总开关').count(), 0);
    assert.equal(await two.getByLabel('2.4 GHz 频段开关').count(), 0);
    assert.equal(await two.getByLabel('带宽').count(), 0);
    assert.equal(await two.getByLabel('密码', { exact: true }).count(), 0);
    assert.equal(await review.isDisabled(), true);
    const passwordRaceChecks = [];
    for (const changeType of ['target', 'source']) {
      passwordRaceChecks.push(await verifyPasswordConflict(browser, changeType));
    }
    console.log(JSON.stringify({
      baselineOpen, candidateOpen, confirmedAttempts: traffic.writes.length, passwordRaceChecks, browser: browser.version(),
    }));
  } finally {
    await browser.close();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
