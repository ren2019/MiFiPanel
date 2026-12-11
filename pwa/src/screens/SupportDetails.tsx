import { Check } from 'lucide-react';
import { languages, useLocale } from '../locale';
import { Card } from '../components';
import { formatBpsShort, formatBytes, formatNumber, trafficTotal } from '../format';
import type { Dashboard } from '../types';
import type { SupportPage } from '../routes';
import { Limitation, PageHeader } from './PageParts';

function Widgets({ locked, data }: { locked: boolean; data: Dashboard | null }) {
  const { locale, t } = useLocale();
  const percent = data?.battery?.percent;
  const battery = percent == null ? '—' : `${formatNumber(percent, locale, 0)}%`;
  const band = data?.signal?.band || '—';
  const traffic = formatBytes(trafficTotal(data?.data_usage), 1, locale);
  const rate = `↓ ${formatBpsShort(data?.speed?.rx_bps, locale)} · ↑ ${formatBpsShort(data?.speed?.tx_bps, locale)}`;
  const tiles: { label: string; value: string; note?: string }[] = locked ? [
    { label: t("电量", "Battery level"), value: battery }, { label: t("信号", "Signal"), value: band },
    { label: t("实时速率", "Live speed"), value: rate }, { label: t("本月用量", "Data usage this month"), value: traffic },
  ] : [
    { label: t("设备状态", "Device status"), value: battery, note: rate }, { label: t("用量概览", "Data usage summary"), value: traffic, note: `${t('本月', 'This month')} · ${band}` },
  ];
  return (
    <div className="screen">
      <PageHeader title={locked ? t("锁屏组件", "Lock screen widgets") : t("桌面组件", "Home screen widgets")} back="management" />
      <Card title={t("样式预览", "Preview")}>
        <div className="widget-row">
          {tiles.map(({ label, value, note }, index) => (
            <div className={`widget-tile ${index % 2 ? 'dark' : 'basic'}`} key={label}>
              <span className="widget-caption">{label}</span><strong>{value}</strong>
              {note && <span className="widget-sub">{note}</span>}
            </div>
          ))}
        </div>
      </Card>
      <Limitation label={t("仅预览", "Preview only")}>{locked
        ? t('网页端无法注册系统锁屏组件。可把 MiFiPanel 添加到主屏幕或安装为网页应用。', 'Web apps cannot add system lock screen widgets. You can add MiFiPanel to your home screen or install it as a web app.')
        : t('网页端无法注册系统桌面组件。可把 MiFiPanel 添加到主屏幕或安装为网页应用。', 'Web apps cannot add system home screen widgets. You can add MiFiPanel to your home screen or install it as a web app.')}</Limitation>
    </div>
  );
}

export function SupportDetails({ page, data }: { page: SupportPage; data: Dashboard | null }) {
  const { locale, setLocale, t } = useLocale();
  if (page === 'widgets' || page === 'lockscreen') return <Widgets locked={page === 'lockscreen'} data={data} />;

  return (
    <div className="screen">
      <PageHeader title={{ guide: t("新手引导", "Getting started"), language: t('语言', 'Language'), feedback: t("反馈与功能建议", "Feedback and feature requests"), privacy: t("隐私与本地数据", "Privacy and local data") }[page]} back="settings" />
      {page === 'guide' && <>
        <Card title={t("连接随身热点", "Connect to a mobile hotspot")}>
          <ol className="guide-steps">
            <li>{t("让手机或电脑访问热点设备，或使用已配置的远程连接。", "Make sure your phone or computer can reach the hotspot, or use an existing remote connection.")}</li>
            <li>{t('进入「设置 → 我的设备」，选择后端后填写 API 地址。OpenUI 和 TopFlow 的同源地址分别为 ', 'Go to Settings → My devices, choose a backend, and enter its API address. The same-origin addresses for OpenUI and TopFlow are ')}<code>/api</code>{t(' 和 ', ' and ')}<code>/datad</code>{t('。', '.')}</li>
            <li>{t("选择设备后，按提示输入该后端使用的凭据。", "Select the device and enter the credentials requested by its backend.")}</li>
          </ol>
        </Card>
        <Limitation label={t("设备兼容性", "Device compatibility")}>{t("支持 OpenUI，以及 TopFlow 的 zwrt-datad 只读连接。请在设备配置中选择对应后端。", "OpenUI and read-only TopFlow via zwrt-datad are available. Choose the backend in the device profile.")}</Limitation>
      </>}
      {page === 'language' && <Card className="list-card">
        <div role="group" aria-label={t('语言', 'Language')}>
          {languages.map(({ locale: value, name }) => (
            <button key={value} type="button" className="list-row" aria-pressed={locale === value}
              lang={value} onClick={() => setLocale(value)}>
              <div><strong>{name}</strong></div>
              {locale === value && <Check size={18} aria-hidden="true" />}
            </button>
          ))}
        </div>
      </Card>}
      {page === 'feedback' && <Card title={t("报告问题", "Report an issue")}>
        <p>{t("请在下载 MiFiPanel 的项目页面报告问题。附上设备型号、完整固件号、后端版本和复现步骤。", "Report issues where you obtained MiFiPanel. Include the device model, full firmware version, backend version, and steps to reproduce.")}</p>
        <p className="muted small">{t("反馈中请省略设备密码、电话号码和短信内容。", "Leave device passwords, phone numbers, and SMS content out of your feedback.")}</p>
      </Card>}
      {page === 'privacy' && <Card title={t("此浏览器保存的数据", "Data stored in this browser")}>
        <dl className="definition-list">
          <div><dt>{t("设备配置", "Device profiles")}</dt><dd>{t("设备名称和 API 地址保存在此浏览器。登录默认限当前标签页，重新加载后需再次登录。勾选记住登录后才按设备保存。", "Device names and API addresses are stored in this browser. By default, you need to sign in again after reloading. Choose Remember sign-in for this device to keep the session across reloads.")}</dd></div>
          <div><dt>{t("设备密码", "Device password")}</dt><dd>{t("登录时发给设备接口。MiFiPanel 不保存输入的密码。", "MiFiPanel sends your password to the device API when you sign in and does not save it.")}</dd></div>
          <div><dt>{t("状态与短信", "Status and SMS")}</dt><dd>{t("当前读数和短信仅在页面运行期间使用。应用不提供云同步。", "The app uses current readings and SMS only while the page is open. There is no cloud sync.")}</dd></div>
          <div><dt>{t("退出连接", "Signing out")}</dt><dd>{t("在设置退出设备登录会清除当前设备的会话。", "Signing out of the device in Settings clears its current session.")}</dd></div>
        </dl>
      </Card>}
    </div>
  );
}
