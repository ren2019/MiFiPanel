import { useLocale } from '../locale';
import { Cable, Gauge, Layers, LockKeyhole, Power, Router, Signal, Smartphone, Wifi } from 'lucide-react';
import type { ReactNode } from 'react';
import { Card } from '../components';
import { PageHeader, PageLink } from './PageParts';

export function Management({ warningContent }: { warningContent: ReactNode }) {
  const { t } = useLocale();
  return (
    <div className="screen">
      <PageHeader title={t("管理", "Management")} />
      {warningContent}
      <section className="page-group">
        <h2>{t("设备管理", "Device management")}</h2>
        <Card className="list-card">
          <PageLink to="backend" title={t("打开设备后台", "Open device admin")} subtitle={t("OpenUI 和原厂管理网页", "OpenUI and the original device admin page")} icon={<Router size={19} />} />
          <PageLink to="traffic" title={t("流量管理", "Data usage")} subtitle={t("今天、本月和累计用量", "Today, this month, and total usage")} icon={<Layers size={19} />} />
          <PageLink to="wifi" title={t("Wi-Fi 管理", "Wi-Fi management")} subtitle={t("热点、信道和连入设备", "Hotspots, channels, and connected devices")} icon={<Wifi size={19} />} />
          <PageLink to="diagnostics" title={t("诊断", "Diagnostics")} subtitle={t("检查设备连接与读数", "Check device connectivity and readings")} icon={<Cable size={19} />} />
          <PageLink to="power" title={t("重启与关机", "Restart and shutdown")} subtitle={t("操作前需要确认", "Requires confirmation")} icon={<Power size={19} />} />
        </Card>
      </section>
      <section className="page-group">
        <h2>{t("网络工具", "Network tools")}</h2>
        <Card className="list-card">
          <PageLink to="speed" title={t("网速测试", "Speed test")} subtitle={t("主动测速 · 当前可查看实时速率", "Run a speed test · Live speeds are available now")} badge={t("即将发布", "Coming soon")} icon={<Gauge size={19} />} />
          <PageLink to="bands" title={t("蜂窝模式与锁定", "Cellular modes and locks")} subtitle={t("网络制式、频段和小区", "Radio technology, bands, and cells")} icon={<Signal size={19} />} />
        </Card>
      </section>
      <section className="page-group">
        <h2>{t("组件", "Widgets")}</h2>
        <Card className="list-card">
          <PageLink to="widgets" title={t("桌面组件", "Home screen widgets")} subtitle={t("样式预览 · 状态和用量", "Preview · Status and data usage")} badge={t("即将发布", "Coming soon")} icon={<Smartphone size={19} />} />
          <PageLink to="lockscreen" title={t("锁屏组件", "Lock screen widgets")} subtitle={t("样式预览 · 电量、信号与流量", "Preview · Battery, signal, and data usage")} badge={t("即将发布", "Coming soon")} icon={<LockKeyhole size={19} />} />
        </Card>
      </section>
    </div>
  );
}
