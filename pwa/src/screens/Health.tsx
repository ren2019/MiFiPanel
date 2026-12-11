import { localizeError, useLocale, type Locale } from '../locale';
import type { ReactNode } from 'react';
import { BatteryCharging } from 'lucide-react';
import { api } from '../api';
import { Card, Stat } from '../components';
import { formatBytes, formatClock, formatNumber, formatTemp, formatUptime } from '../format';
import { batteryStateText, reading, sourceLabel } from '../health';
import { normalizeBattery, normalizeFreshness, normalizeThermal } from '../normalize';
import type { Backend } from '../profiles';
import type { BatteryInfo, Dashboard, SourceFreshness } from '../types';
import { PageHeader, PageLink } from './PageParts';
import { useHealthDetail } from './useHealthDetail';

const probeLabels: Record<string, [string, string]> = {
  cpu_0: ['CPU 0', 'CPU 0'], cpu_1: ['CPU 1', 'CPU 1'], cpu_2: ['CPU 2', 'CPU 2'], cpu_3: ['CPU 3', 'CPU 3'],
  usb: ['USB', 'USB'], sdr: ['SDR', 'SDR'],
  modem: ['基带', 'Modem'],
  modem_ss0: ['基带子系统 0', 'Modem subsystem 0'],
  modem_ss1: ['基带子系统 1', 'Modem subsystem 1'],
  modem_ss2: ['基带子系统 2', 'Modem subsystem 2'],
  battery: ['电池', 'Battery'],
  eth_phy: ['以太网 PHY', 'Ethernet PHY'],
  pmic: ['电源管理', 'Power management'],
  xo_therm: ['晶振', 'Crystal oscillator'],
  pa: ['功放', 'Power amplifier'],
};

interface HealthReadout {
  data: Dashboard | null;
  failed: boolean;
  updatedAt: number | null;
  demo: boolean;
  backend: Backend;
}

function Source({ source, failed }: { source?: SourceFreshness; failed: boolean }) {
  const { locale } = useLocale();
  const label = sourceLabel(source, failed, locale);
  return label && <span className="muted small telemetry-source">{label}</span>;
}

function measure(value: number | null | undefined, locale: Locale, unit: string): string | null {
  return value == null ? null : `${formatNumber(value, locale)}${unit}`;
}

const chargeTypeText: ReadonlyMap<string, [string, string]> = new Map([
  ['Fast', ['快充', 'Fast charging']], ['Trickle', ['涓流充电', 'Trickle charging']],
  ['Standard', ['标准充电', 'Standard charging']], ['None', ['无', 'None']],
]);

function SupplementalBatteryStats({ battery, stale }: { battery?: BatteryInfo; stale: boolean }) {
  const { locale, t } = useLocale();
  const chargeType = battery?.charge_type;
  const chargeTypeLabel = chargeType == null ? undefined : chargeTypeText.get(chargeType);
  return <>
    <Stat label={t("充电类型", "Charge type")} value={reading(chargeTypeLabel ? t(...chargeTypeLabel) : chargeType, undefined, stale, locale)} />
    <Stat label={t("预计续航", "Estimated battery life")} value={reading(formatUptime(battery?.time_to_empty_secs, locale), undefined, stale, locale)} />
    <Stat label={t("预计充满时间（至 100%）", "Estimated time to 100%")} value={reading(formatUptime(battery?.time_to_full_secs, locale), undefined, stale, locale)} />
  </>;
}

function BatteryHealth({ data, failed, demo, updatedAt, backend }: HealthReadout) {
  const { locale, t } = useLocale();
  const privateDetails = backend !== 'datad' && data?.access === 'private' && !demo;
  const detail = useHealthDetail(api.batteryDetail, privateDetails && !failed ? updatedAt : null);
  const captured = privateDetails ? detail.reading : undefined;
  const battery = data?.battery;
  const extra = captured ? normalizeBattery(captured.data) : battery;
  const staleExtra = failed || detail.stale;
  const source = data?.sources?.battery;
  return (
    <Card title={t("电池", "Battery")}>
      <div className="detail-stats">
        <Stat label={t("电量", "Battery level")} value={reading(measure(battery?.percent, locale, '%'), source, failed, locale)} />
        <Stat label={t("状态", "Status")} value={reading(battery?.state ? t(...batteryStateText[battery.state]) : null, source, failed, locale)} />
        <Stat label={t("电池温度", "Battery temperature")} value={reading(formatTemp(battery?.temperature_c, locale), source, failed, locale)} />
        <Stat label={t("电压", "Voltage")} value={reading(measure(battery?.voltage_mv, locale, ' mV'), source, failed, locale)} />
        <Stat label={t("电流", "Current")} value={reading(measure(battery?.current_ma, locale, ' mA'), source, failed, locale)} />
        {(privateDetails || demo) && <SupplementalBatteryStats battery={extra} stale={staleExtra} />}
      </div>
      <Source source={source} failed={failed && !!battery} />
      {captured && <p className="muted small telemetry-source">{t('电池详情接收于', 'Battery details received at')} {formatClock(captured.receivedAt, locale)}</p>}
      {privateDetails && detail.error && <p className="muted small" role="status">{t('电池详情读取失败。', 'Could not read battery details. ')}{localizeError(detail.error, t, '')}</p>}
    </Card>
  );
}

function ProcessorHealth({ data, failed, demo }: HealthReadout) {
  const { locale, t } = useLocale();
  const source = data?.sources?.cpu;
  const memorySource = data?.sources?.memory;
  const cores = data?.cpu?.cores?.map((usage, index) => ({ label: t(`CPU ${index} 使用率`, `CPU ${index} usage`), usage }));
  const memorySize = (kibibytes?: number | null) =>
    reading(formatBytes(kibibytes == null ? null : kibibytes * 1024, 1, locale), memorySource, failed, locale);
  return (
    <Card title={t("CPU 与内存", "CPU and memory")}>
      <div className="detail-stats">
        <Stat label={t("CPU 使用率", "CPU usage")} value={reading(measure(data?.cpu?.usage, locale, '%'), source, failed, locale)} />
        {cores?.map(({ label, usage }) =>
          <Stat key={label} label={label} value={reading(measure(usage, locale, '%'), source, failed, locale)} />
        )}
        {(data?.access === 'private' || demo) && <>
          <Stat label={t("内存总量", "Total memory")} value={memorySize(data?.memory?.total)} />
          <Stat label={t("可用内存", "Available memory")} value={memorySize(data?.memory?.available)} />
          <Stat label={t("内存使用率", "Memory usage")} value={reading(measure(data?.memory?.usage, locale, '%'), memorySource, failed, locale)} />
        </>}
      </div>
      <Source source={source} failed={failed && !!data?.cpu} />
      {memorySource && <Source source={memorySource} failed={failed} />}
    </Card>
  );
}

function usePrivateThermalDetail({ data, demo, failed, updatedAt, backend }: HealthReadout) {
  const thermal = data?.thermal;
  const hasProbes = Object.keys(thermal?.zones ?? {}).length > 0 || thermal?.modem_supported != null;
  const enabled = backend !== 'datad' && data?.access === 'private' && !demo && !hasProbes;
  const detail = useHealthDetail(api.thermal, enabled && !failed ? updatedAt : null);
  return enabled ? detail : { reading: undefined, error: undefined, stale: false };
}

function TemperatureHealth(readout: HealthReadout) {
  const { locale, t } = useLocale();
  const { data, failed } = readout;
  const thermal = data?.thermal;
  const { reading: captured, error, stale } = usePrivateThermalDetail(readout);
  const raw = captured?.data;
  const probes = raw ? normalizeThermal(null, raw) : thermal;
  const zones = Object.entries(probes?.zones ?? {});
  const modemSource = raw ? normalizeFreshness(raw.source) : data?.sources?.modem;
  const staleProbes = failed || stale;
  const modem = probes?.modem_supported === false ? reading(t("设备不支持", "Unsupported"), modemSource, staleProbes, locale) : reading(formatTemp(probes?.modem, locale), modemSource, staleProbes, locale);
  return (
    <Card title={t("温度探头", "Temperature sensors")}>
      <div className="detail-stats">
        <Stat label={t("CPU 温度", "CPU temperature")} value={reading(formatTemp(thermal?.cpu, locale), data?.sources?.thermal, failed, locale)} />
        <Stat label={t("基带温度", "Modem temperature")} value={modem} />
        {zones.filter(([name]) => name !== 'modem').map(([name, temperature]) => {
          const label = probeLabels[name];
          return <Stat key={name} label={label ? t(...label) : name}
            value={reading(formatTemp(temperature, locale), undefined, staleProbes, locale)} />;
        })}
      </div>
      <Source source={data?.sources?.thermal} failed={failed && !!thermal} />
      {modemSource && <Source source={modemSource} failed={staleProbes} />}
      {captured && <p className="muted small telemetry-source">{t('温度探头接收于', 'Sensor readings received at')} {formatClock(captured.receivedAt, locale)}</p>}
      {error && <p className="muted small" role="status">{t('温度探头读取失败。', 'Could not read temperature sensors. ')}{localizeError(error, t, '')}</p>}
    </Card>
  );
}

export function Health({ warningContent, ...readout }: HealthReadout & { warningContent?: ReactNode }) {
  const { t } = useLocale();
  return (
    <div className="screen">
      <PageHeader title={t("设备健康", "Device health")} back="status" />
      {warningContent}
      {readout.failed && <p className="hint-box error" role="status">{t("设备状态刷新失败。上次读数已标记。", "Could not refresh device status. Previous readings are marked.")}</p>}
      <BatteryHealth {...readout} />
      {(readout.backend === 'openui' && (readout.data?.access === 'private' || readout.demo)) && <PageLink to="charge" title={t("充电控制", "Charge control")}
        icon={<BatteryCharging size={18} aria-hidden="true" />} />}
      <ProcessorHealth {...readout} />
      <TemperatureHealth {...readout} />
    </div>
  );
}
