import { useLocale } from '../locale';
import type { ReactNode } from 'react';
import { Activity, BatteryCharging, Cpu, Download, Gauge, Radio, Thermometer, Upload, Users, Wifi } from 'lucide-react';
import { BatteryRing, Card, ClientsList, SignalBars, Sparkline, Stat } from '../components';
import { formatBps, formatBytes, formatClock, formatNumber, formatTemp, formatUptime, signalLabel, trafficTotal } from '../format';
import { batteryStateText, reading } from '../health';
import type { Backend, ListedDevice } from '../profiles';
import type { ClientInfo, ConnectionState, Dashboard } from '../types';
import type { RatePoint } from '../useDevice';
import { DeviceAvatar } from './DeviceAvatar';
import { MetricLink, PageLink } from './PageParts';

export function Status({
  data,
  clients,
  history,
  updatedAt,
  connection,
  error,
  demo,
  deviceName,
  activeProfile,
  backend,
  warningContent,
}: {
  data: Dashboard | null;
  clients: ClientInfo[];
  history: RatePoint[];
  updatedAt: number | null;
  connection: ConnectionState;
  error: string | null;
  demo: boolean;
  deviceName: string;
  activeProfile?: ListedDevice;
  backend: Backend;
  warningContent?: ReactNode;
}) {
  const { locale, t } = useLocale();
  const datad = backend === 'datad';
  const battery = data?.battery;
  const speed = data?.speed;
  const signal = data?.signal;
  const thermal = data?.thermal;
  const usage = data?.data_usage;
  const device = data?.device;
  const usedBytes = trafficTotal(usage);
  const limit = usage?.limit_bytes ?? null;
  const percentUsed = limit != null && limit > 0 && usedBytes != null ? (usedBytes / limit) * 100 : null;
  const planUsage = percentUsed == null ? '' : t(`已用 ${formatNumber(percentUsed, locale, 0)}%`, `${formatNumber(percentUsed, locale, 0)}% used`);
  const failed = connection === 'error';
  const sources = data?.sources;
  const read = (value: string | null | undefined, source: string) => reading(value, sources?.[source], failed, locale);
  const quality = signalLabel(failed || sources?.signal?.stale ? null : signal?.rsrp, locale);
  const wan = failed || sources?.wan?.stale || data?.wan_up == null ? null : data.wan_up;
  const hasBatteryDetail = battery?.temperature_c != null || battery?.voltage_mv != null || battery?.current_ma != null;
  const connectionTone = demo ? undefined : { online: 'good', connecting: 'fair', error: 'poor', disconnected: undefined }[connection];
  const statusLabel = demo ? t("演示", "Demo") : {
    online: t("设备在线", "Device online"),
    connecting: t("连接中", "Connecting"),
    error: updatedAt ? t("读数已过期", "Readings out of date") : t("连接中断", "Connection lost"),
    disconnected: t("未连接", "Disconnected"),
  }[connection];

  return (
    <div className="screen">
      <header className="hero-head">
        <div>
          <h1 className="device-name" title={deviceName}>{deviceName}</h1>
          {signal?.operator && <span className="eyebrow">{read(signal.operator, 'signal')}</span>}
          {signal?.network_type && <span className="hero-badge">{read(signal.network_type, 'signal')}</span>}
        </div>
        <span className="live-dot" data-tone={connectionTone}
          title={connection === 'online' && !demo ? t("MiFiPanel 可以读取设备数据", "MiFiPanel can read data from the device") : undefined}>{statusLabel}</span>
      </header>

      {error && <p className="hint-box error" role="status">{updatedAt ? t(`显示上次读数。${error}`, `Showing previous readings. ${error}`) : error}</p>}
      {wan === false && <p className="hint-box error" role="status">{t("蜂窝网络未连接", "Cellular network disconnected")}</p>}
      {warningContent}

      <Card className="list-card device-strip">
        <PageLink to="devices" title={t("我的设备", "My devices")} subtitle={t("添加或切换", "Add or switch")} icon={<DeviceAvatar profile={activeProfile} />} />
      </Card>

      <Card className="battery-card">
        <BatteryRing percent={battery?.percent ?? null} />
        <div className="battery-copy">
          <span className="card-title">
            <BatteryCharging size={16} /> {t("电池", "Battery")}
          </span>
          <strong>{read(battery?.state ? t(...batteryStateText[battery.state]) : null, 'battery')}</strong>
          {hasBatteryDetail && <div className="battery-stats">
            {battery?.temperature_c != null && <Stat label={t("温度", "Temp.")} value={formatTemp(battery.temperature_c, locale)} />}
            {battery?.voltage_mv != null && <Stat label={t("电压", "Voltage")} value={`${formatNumber(battery.voltage_mv / 1000, locale, 2)} V`} />}
            {battery?.current_ma != null && <Stat label={t("电流", "Current")} value={`${formatNumber(battery.current_ma, locale)} mA`} />}
          </div>}
          {(failed || sources?.battery?.stale) && battery && <span className="muted small">{t("旧读数", "Previous reading")}</span>}
        </div>
      </Card>

      <Card className="rate-card">
        {datad && <span className="muted small">{t("内置基带 · 5G", "Integrated modem · 5G")}</span>}
        <div className="rate-row">
          <div className="rate">
            <span className="card-title">
              <Download size={15} /> {t("下行", "Download")}
            </span>
            <strong>{read(formatBps(speed?.rx_bps, locale), 'speed')}</strong>
            <Sparkline points={history} field="rx" />
          </div>
          <div className="rate">
            <span className="card-title">
              <Upload size={15} /> {t("上行", "Upload")}
            </span>
            <strong>{read(formatBps(speed?.tx_bps, locale), 'speed')}</strong>
            <Sparkline points={history} field="tx" />
          </div>
        </div>
        <span className="muted small">
          <Activity size={12} /> {t("最近 60 次采样", "Last 60 samples")} · {formatClock(updatedAt, locale)}
        </span>
      </Card>

      <div className="grid-2">
        <Card className="compact">
          <span className="card-title">
            <Radio size={15} /> <MetricLink to="signal">{t("信号详情", "Signal details")}</MetricLink>
          </span>
          <div className="signal-line">
            <SignalBars rsrp={failed || sources?.signal?.stale ? null : signal?.rsrp} />
            <strong>{read(signal?.rsrp != null ? `${formatNumber(signal.rsrp, locale)} dBm` : null, 'signal')}</strong>
          </div>
          <span className="muted small">
            {quality.text} · {read(signal?.band, 'signal')}
          </span>
        </Card>

        <Card className="compact">
          <span className="card-title">
            <Gauge size={15} /> {t("质量", "Signal quality")}
          </span>
          <div className="metric-row">
            <Stat label="SINR" value={read(signal?.sinr != null ? `${formatNumber(signal.sinr, locale)} dB` : null, 'signal')} />
            <Stat label="RSRQ" value={read(signal?.rsrq != null ? `${formatNumber(signal.rsrq, locale)} dB` : null, 'signal')} />
          </div>
          <span className="muted small">PCI {read(signal?.pci?.toString(), 'signal')}</span>
        </Card>

        <Card className="compact">
          <span className="card-title">
            <Thermometer size={15} /> <MetricLink to="health">{t("设备健康", "Device health")}</MetricLink>
          </span>
          <div className="metric-row">
            <Stat label="CPU" value={read(formatTemp(thermal?.cpu, locale), 'thermal')} />
            <Stat label={t("基带", "Modem")} value={thermal?.modem_supported === false ? t("设备不支持", "Unsupported") : read(formatTemp(thermal?.modem, locale), 'modem')} />
            {battery?.temperature_c != null && <Stat label={t("电池", "Battery")} value={read(formatTemp(battery.temperature_c, locale), 'battery')} />}
          </div>
        </Card>

        {(demo || data?.access === 'private') && <Card className="compact">
          <span className="card-title">
            <Cpu size={15} /> {t("设备", "Device")}
          </span>
          <div className="metric-row">
            <Stat label={t("运行", "Uptime")} value={reading(formatUptime(device?.uptime_secs, locale), undefined, failed, locale)} />
            <Stat label={t("负载", "Load")} value={reading(device?.load_avg?.[0] != null ? formatNumber(device.load_avg[0], locale, 2) : null, undefined, failed, locale)} />
          </div>
        </Card>}
      </div>

      <Card>
        <span className="card-title">
          <Wifi size={15} /> <MetricLink to="traffic">{t("流量管理", "Data usage")}</MetricLink>
        </span>
        {datad ? <div className="traffic-row">
          <Stat label={t('内置基带会话下行', 'Integrated modem session download')} value={read(formatBytes(usage?.session?.rx_bytes, 1, locale), 'data_usage')} />
          <Stat label={t('内置基带会话上行', 'Integrated modem session upload')} value={read(formatBytes(usage?.session?.tx_bytes, 1, locale), 'data_usage')} />
        </div> : <div className="traffic-row">
          <Stat label={t("本月已用", "Used this month")} value={read(formatBytes(usedBytes, 1, locale), 'data_usage')} />
          <Stat label={t("今日已用", "Used today")} value={read(formatBytes(trafficTotal(usage?.day), 1, locale), 'data_usage')} />
          <Stat label={t("本月下行", "Monthly download")} value={read(formatBytes(usage?.rx_bytes, 1, locale), 'data_usage')} />
          <Stat label={t("本月上行", "Monthly upload")} value={read(formatBytes(usage?.tx_bytes, 1, locale), 'data_usage')} />
        </div>}
        {percentUsed != null && (
          <div className="traffic-plan">
            <div className="muted small traffic-plan-label">
              <span>{t("套餐", "Plan")} {read(formatBytes(limit, 1, locale), 'data_usage')}</span><span>{planUsage}</span>
            </div>
            <div className="progress" role="progressbar" aria-label={t("套餐用量", "Plan usage")} aria-valuemin={0}
              aria-valuemax={100} aria-valuenow={Math.min(100, Math.round(percentUsed))}
              aria-valuetext={planUsage}>
              <div className="progress-fill" style={{ width: `${Math.min(100, percentUsed)}%` }} />
            </div>
          </div>
        )}
      </Card>

      {(demo || data?.access === 'private') && <Card>
        <span className="card-title">
          <Users size={15} /> <MetricLink to="clients">{t('连入设备', 'Connected devices')} · {formatNumber(clients.length, locale)}</MetricLink>
        </span>
        <ClientsList clients={clients} />
      </Card>}
    </div>
  );
}
