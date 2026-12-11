import { localizeError, useLocale } from '../locale';
import { Button } from '@magpie-ui/react';
import { Activity, ExternalLink, Radio, Router, Terminal, Users } from 'lucide-react';
import { useState } from 'react';
import { CellularSettings } from '../cellular/CellularSettings';
import { Card, ClientsList, Stat } from '../components';
import { carrierRoleLabel, formatBps, formatBytes, formatClock, formatNumber, trafficTotal } from '../format';
import { reading, sourceLabel } from '../health';
import { openUiPanelUrl, type Backend as DeviceBackend } from '../profiles';
import type { DevicePage } from '../routes';
import type { ClientInfo, ConnectionState, Dashboard, TrafficPeriod } from '../types';
import { Limitation, PageHeader, PageLink } from './PageParts';
import { Wifi } from './Wifi';

function Traffic({ data, failed, demo, backend }: { data: Dashboard | null; failed: boolean; demo: boolean; backend: DeviceBackend }) {
  const { locale, t } = useLocale();
  const usage = data?.data_usage;
  const source = data?.sources?.data_usage;
  const amount = (value: number | null | undefined) => reading(formatBytes(value, 1, locale), source, failed, locale);
  const datad = backend === 'datad';
  const privateDetails = !datad && (data?.access === 'private' || demo);
  const periods: { label: string; values?: Partial<TrafficPeriod> }[] = datad ? [{ label: t('内置基带会话', 'Integrated modem session'), values: usage?.session }] : [
    { label: t("今日", "Today"), values: usage?.day },
    { label: t("本月", "This month"), values: usage ?? undefined },
    { label: t("累计", "Total"), values: usage?.total },
    ...(privateDetails ? [{ label: t("本计费周期", "This billing cycle"), values: usage?.cycle }, { label: t("本次开机", "Since startup"), values: usage?.since_power_on }] : []),
  ];
  return (
    <div className="screen">
      <PageHeader title={t("流量管理", "Data usage")} back="status" />
      {!datad && <Card className="readout-banner" title={t("本月已用", "Used this month")}><strong>{amount(trafficTotal(usage))}</strong>
        <span className="muted small">{sourceLabel(source, failed && usage != null, locale)}</span></Card>}
      {periods.map(({ label, values }) => (
        <Card key={label} title={label}>
          <div className="traffic-row">
            <Stat label={t("合计", "Total")} value={amount(trafficTotal(values))} />
            <Stat label={t("下行", "Download")} value={amount(values?.rx_bytes)} />
            <Stat label={t("上行", "Upload")} value={amount(values?.tx_bytes)} />
          </div>
        </Card>
      ))}
      {privateDetails && <Card title={t("计费设置", "Billing settings")}>
        <div className="detail-stats">
          <Stat label={t("套餐上限", "Plan limit")} value={amount(usage?.limit_bytes)} />
          <Stat label={t("周期重置日", "Monthly reset day")} value={reading(usage?.reset_day != null ? t(`每月 ${usage.reset_day} 日`, `Day ${usage.reset_day} of each month`) : null, source, failed, locale)} />
        </div>
      </Card>}
      {privateDetails && <Limitation label={t("只读", "Read-only")}>{t("修改套餐或清零流量请在设备后台完成。", "Open device admin to change the plan or reset data usage.")}</Limitation>}
    </div>
  );
}

function Signal({ data, failed }: { data: Dashboard | null; failed: boolean }) {
  const { locale, t } = useLocale();
  const signal = data?.signal;
  const carriers = signal?.carriers ?? [];
  const source = data?.sources?.signal;
  const signalValue = (value: number | null | undefined, unit = '') =>
    reading(value == null ? null : `${formatNumber(value, locale)}${unit ? ` ${unit}` : ''}`, source, failed, locale);
  return (
    <div className="screen">
      <PageHeader title={t("信号详情", "Signal details")} back="status" />
      <Card className="readout-banner" title={[signal?.operator, signal?.network_type].filter(Boolean).join(' · ') || t("蜂窝网络", "Cellular network")}>
        <strong>{signalValue(signal?.rsrp, 'dBm')}</strong>
        <span>{reading(signal?.band, source, failed, locale)}</span>
        <span className="muted small">{sourceLabel(source, failed && signal != null, locale)}</span>
      </Card>
      <Card title={t("连接参数", "Connection parameters")}>
        <div className="detail-stats">
          <Stat label="SINR" value={signalValue(signal?.sinr, 'dB')} />
          <Stat label="RSRQ" value={signalValue(signal?.rsrq, 'dB')} />
          <Stat label="PCI" value={signalValue(signal?.pci)} />
          <Stat label="QCI" value={signalValue(signal?.qci)} />
        </div>
      </Card>
      <section className="page-group">
        <h2>{t('载波', 'Carriers')} · {formatNumber(carriers.length, locale)}</h2>
        {carriers.map((carrier, index) => (
          <Card key={`${carrier.radio}-${carrier.band}-${carrier.channel ?? index}-${carrier.pci ?? ''}`}
            title={`${carrier.radio} ${carrier.band} · ${carrierRoleLabel(carrier.role, t)}`} icon={<Radio size={15} />}>
            <div className="detail-stats">
              <Stat label="RSRP" value={signalValue(carrier.rsrp, 'dBm')} />
              <Stat label="SINR" value={signalValue(carrier.sinr, 'dB')} />
              <Stat label="RSRQ" value={signalValue(carrier.rsrq, 'dB')} />
              <Stat label="PCI" value={signalValue(carrier.pci)} />
              <Stat label={t("频道号", "Channel number")} value={signalValue(carrier.channel)} />
            </div>
          </Card>
        ))}
        {carriers.length === 0 && <Limitation label={t("设备未提供", "Unavailable from device")}>{t("当前响应未包含可识别的载波明细。", "The device response contains no recognized carrier details.")}</Limitation>}
      </section>
      <Card title={t("信号指标说明", "Signal metrics")}>
        <dl className="definition-list">
          <div><dt>RSRP</dt><dd>{t("接收信号功率，数值越接近零通常越强。", "Received signal power. Values closer to zero generally indicate a stronger signal.")}</dd></div>
          <div><dt>SINR</dt><dd>{t("信号相对干扰和噪声的比值，通常越高越好。", "The ratio of signal to interference and noise. Higher is generally better.")}</dd></div>
          <div><dt>RSRQ</dt><dd>{t("参考信号接收质量，数值越接近零通常越好。", "Reference signal received quality. Values closer to zero are generally better.")}</dd></div>
          <div><dt>PCI／QCI</dt><dd>{t("分别是物理小区标识和网络服务质量类别。未返回的字段显示为「缺测」。", "Physical cell identity and quality-of-service class, respectively. Missing fields show “No reading”.")}</dd></div>
        </dl>
      </Card>
    </div>
  );
}

function Backend({ address }: { address: string }) {
  const { t } = useLocale();
  const panel = openUiPanelUrl(address);
  const stock = address === '/api' ? 'http://192.168.0.1/' : null;
  return (
    <div className="screen">
      <PageHeader title={t("设备后台", "Device admin")} back="management" />
      <Card className="list-card">
        {panel && <a className="list-row page-link" href={panel} target="_blank" rel="noreferrer">
          <Router size={20} /><div><strong>{t("OpenUI 管理面板", "OpenUI admin panel")}</strong><span className="muted small">{panel}</span></div><ExternalLink size={16} />
        </a>}
        {stock && <a className="list-row page-link" href={stock} target="_blank" rel="noreferrer">
          <Router size={20} /><div><strong>{t("原厂 Web 后台", "Original device admin page")}</strong><span className="muted small">{stock}</span></div><ExternalLink size={16} />
        </a>}
        <PageLink to="connection" title={t("网络检查", "Network check")} icon={<Activity size={18} />} />
        <PageLink to="clients" title={t("连入设备", "Connected devices")} icon={<Users size={18} />} />
        <PageLink to="terminal" title={t("SSH 终端", "SSH terminal")} badge={t("即将发布", "Coming soon")} icon={<Terminal size={18} />} />
      </Card>
      {!panel && <Limitation label={t("后台地址未知", "Admin page address unknown")}>{t("当前只配置了 API 地址。自定义反代未提供独立的管理网页地址。", "Only the API address is configured. This reverse proxy does not provide a separate admin page address.")}</Limitation>}
    </div>
  );
}

function Connection({ address, connection, updatedAt, demo, wan, refresh, backend }: {
  address: string;
  connection: ConnectionState;
  updatedAt: number | null;
  demo: boolean;
  wan: boolean | null;
  backend: DeviceBackend;
  refresh: () => Promise<void>;
}) {
  const { locale, t } = useLocale();
  const [result, setResult] = useState<{ kind: 'success' } | { kind: 'error'; error: unknown }>();
  const [checking, setChecking] = useState(false);
  return (
    <div className="screen">
      <PageHeader title={t("网络检查", "Network check")} back="diagnostics" />
      <Card title={t("移动网络", "Cellular network")}>
        <dl className="definition-list">
          <div><dt>{t("连接状态", "Connection status")}</dt><dd>{connection !== 'online' || wan == null ? t("状态未知", "Unknown") : wan ? t("已连接", "Connected") : t("未连接", "Disconnected")}</dd></div>
          <div><dt>{t("公网探测", "Internet reachability")}</dt><dd>{t("未探测", "Not tested")}</dd></div>
        </dl>
      </Card>
      <Card title={t("设备连接", "Device connection")}>
        <dl className="definition-list">
          <div><dt>{t("后端", "Backend")}</dt><dd>{demo ? t("演示数据", "Demo data") : backend === 'datad' ? 'zwrt-datad' : 'OpenUI'}</dd></div>
          <div><dt>{t("API 地址", "API address")}</dt><dd className="break-value">{address}</dd></div>
          <div><dt>{t("读取状态", "Read status")}</dt><dd>{{ online: t("已连接", "Connected"), connecting: t("正在连接", "Connecting"), error: t("读取失败", "Read failed"), disconnected: t("未连接", "Disconnected") }[connection]}</dd></div>
          <div><dt>{t("上次读取", "Last read")}</dt><dd>{formatClock(updatedAt, locale)}</dd></div>
        </dl>
        <Button className="primary" type="button" disabled={checking || demo} onClick={async () => {
          setChecking(true);
          setResult(undefined);
          try {
            await refresh();
            setResult({ kind: 'success' });
          } catch (error) {
            setResult({ kind: 'error', error });
          } finally {
            setChecking(false);
          }
        }}>{checking ? t("检查中…", "Checking…") : t("重新检测连接", "Check connection again")}</Button>
        {result && <p className={`hint-box ${result.kind === 'error' ? 'error' : ''}`} role="status">{result.kind === 'error' ? localizeError(result.error, t, t('连接检查失败', 'Connection check failed'))
          : t('设备状态读取成功。', 'Device status read successfully.')}</p>}
      </Card>
      {demo && <Limitation label={t("演示模式", "Demo mode")}>{t("连接真机后可检查 OpenUI 接口。", "Connect to a device to check its OpenUI API.")}</Limitation>}
      <Card className="list-card"><PageLink to="devices" title={t("管理已保存设备", "Manage saved devices")} icon={<Router size={18} />} /></Card>
    </div>
  );
}

function Speed({ data }: { data: Dashboard | null }) {
  const { locale, t } = useLocale();
  return (
    <div className="screen">
      <PageHeader title={t("网速测试", "Speed test")} back="management" />
      <Card title={t("当前设备速率", "Current device throughput")}><div className="detail-stats">
        <Stat label={t("下行", "Download")} value={formatBps(data?.speed?.rx_bps, locale)} /><Stat label={t("上行", "Upload")} value={formatBps(data?.speed?.tx_bps, locale)} />
      </div></Card>
      <Limitation label={t("即将发布", "Coming soon")}>{t("上方显示设备正在传输的数据速率。公网测速需要验证测试流量确实经当前热点出口，远程管理路径无法保证这一点。", "These rates show current device traffic. An internet speed test must verify that test traffic passes through this hotspot, which a remote management connection cannot guarantee.")}</Limitation>
      <Button className="primary" type="button" disabled>{t("开始测速", "Start speed test")}</Button>
    </div>
  );
}

export function DeviceDetails({ page, data, clients, demo, address, connection, updatedAt, refresh, backend }: {
  page: Exclude<DevicePage, 'power' | 'devices'>;
  data: Dashboard | null;
  backend: DeviceBackend;
  clients: ClientInfo[];
  demo: boolean;
  address: string;
  connection: ConnectionState;
  updatedAt: number | null;
  refresh: () => Promise<void>;
}) {
  const { locale, t } = useLocale();
  switch (page) {
    case 'connection': return <Connection address={address} connection={connection} updatedAt={updatedAt}
      demo={demo} backend={backend} wan={data?.sources?.wan?.stale ? null : data?.wan_up ?? null} refresh={refresh} />;
    case 'signal': return <Signal data={data} failed={connection === 'error'} />;
    case 'traffic': return <Traffic data={data} failed={connection === 'error'} demo={demo} backend={backend} />;
    case 'wifi': return <Wifi demo={demo} clients={clients} address={address} />;
    case 'clients': return <div className="screen"><PageHeader title={t("连入设备", "Connected devices")} back={backend === 'openui' ? 'wifi' : 'status'} /><Card title={t('当前设备', 'Current device') + ' · ' + formatNumber(clients.length, locale)}><ClientsList clients={clients} /></Card></div>;
    case 'backend': return <Backend address={address} />;
    case 'terminal': return <div className="screen">
      <PageHeader title={t("SSH 终端", "SSH terminal")} back="backend" />
      <Limitation label={t("即将发布", "Coming soon")}>{t("MiFiPanel 的连接只提供设备 API。需要交互式维护时，请使用本机的 SSH 客户端。", "MiFiPanel connects through the device API. For interactive maintenance, use an SSH client on your computer.")}</Limitation>
      <Button className="primary" type="button" disabled>{t("打开终端", "Open terminal")}</Button>
    </div>;
    case 'bands': return <CellularSettings data={data} demo={demo} connection={connection} refresh={refresh} />;
    case 'speed': return <Speed data={data} />;
  }
}
