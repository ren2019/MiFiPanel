import { useLocale } from './locale';
import { useEffect, useState } from 'react';
import { Card } from './components';
import { Activity, CircleDot, MessageSquare, Router, Settings2, SlidersHorizontal } from 'lucide-react';
import { ChargePage } from './charge/ChargePage';
import { Appearance } from './screens/Appearance';
import { Connect } from './screens/Connect';
import { DeviceDetails } from './screens/DeviceDetails';
import { DeviceProfiles } from './screens/DeviceProfiles';
import { Diagnostics } from './screens/Diagnostics';
import { diagnosticsCadence } from './diagnostics/history';
import { Health } from './screens/Health';
import { TelemetryWarnings, useWarningRecoveries } from './screens/TelemetryWarnings';
import { assessWarnings } from './health';
import { Management } from './screens/Management';
import { Settings } from './screens/Settings';
import { Sms } from './screens/Sms';
import { Status } from './screens/Status';
import { SupportDetails } from './screens/SupportDetails';
import { onProfilesChange, readProfiles, type ListedDevice } from './profiles';
import { PageHeader, PageLink } from './screens/PageParts';
import { activeTab, isDevicePage, privatePageTitles, readRoute, requiresDevice, routeHref, type Route, type Tab } from './routes';
import { useDevice } from './useDevice';
import { PowerPage } from './power/PowerPage';
import { usePowerOperation } from './power/usePowerOperation';

const readOnlyPages = new Set<Route>(['status', 'signal', 'health', 'diagnostics', 'connection', 'clients', 'traffic']);

const navigation = [
  { id: 'status', label: ['状态', 'Status'], icon: CircleDot },
  { id: 'sms', label: ['短信', 'SMS'], icon: MessageSquare },
  { id: 'diagnostics', label: ['诊断', 'Diagnostics'], icon: Activity },
  { id: 'management', label: ['管理', 'Management'], icon: SlidersHorizontal },
  { id: 'settings', label: ['设置', 'Settings'], icon: Settings2 },
] satisfies { id: Tab; label: [string, string]; icon: typeof CircleDot }[];

export default function App() {
  const { t } = useLocale();
  const [page, setPage] = useState(readRoute);
  const power = usePowerOperation();
  const device = useDevice({
    paused: power.pending,
    signedInPage: readOnlyPages.has(page),
    publicOnly: page !== 'status' && page !== 'health' && !privatePageTitles[page],
    minimumSpacing: page === 'diagnostics' ? diagnosticsCadence : 0,
  });

  useEffect(() => {
    const syncPage = () => {
      setPage(readRoute());
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', syncPage);
    return () => window.removeEventListener('hashchange', syncPage);
  }, []);

  const offlineDuringPower = power.operation?.kind === 'waiting-for-recovery' && power.operation.address === device.address;
  const reading = offlineDuringPower
    ? { ...device, connection: 'error' as const, error: t('设备连接已中断，正在等待恢复。', 'Device connection lost. Waiting for it to come back.') }
    : device;
  return (
    <div className="app">
      <main className="app-main"><DeviceView key={device.sessionVersion} device={reading} page={page} power={power} /></main>
      <nav className="bottom-nav" aria-label={t('主导航', 'Main navigation')}>
        {navigation.map(({ id, label, icon: Icon }) => (
          <a key={id} href={routeHref(id)} aria-current={activeTab(page) === id ? 'page' : undefined}>
            <Icon size={20} aria-hidden="true" /><span>{t(...label)}</span>
          </a>
        ))}
      </nav>
    </div>
  );
}

interface DeviceViewProps {
  device: ReturnType<typeof useDevice>;
  page: Route;
  power: ReturnType<typeof usePowerOperation>;
}

function deviceGate({ device, page }: Pick<DeviceViewProps, 'device' | 'page'>, showingPowerResult: boolean) {
  const required = requiresDevice(page);
  if (!device.demo && device.address === null && required) return 'select';
  const readOnly = device.backend !== 'openui';
  if (readOnly && required && !readOnlyPages.has(page)) return 'read-only';
  if (!device.hasSession && !showingPowerResult && (privatePageTitles[page] || readOnly && required)) return 'login';
  return 'ready';
}

function DeviceView({ device, page, power }: DeviceViewProps) {
  const { locale, t } = useLocale();
  const { demo, address, sessionVersion } = device;
  const [, setProfileRevision] = useState(0);
  useEffect(() => onProfilesChange(() => setProfileRevision((revision) => revision + 1)), []);
  const activeProfile = demo ? undefined : readProfiles(address, device.deviceHostname, locale).find((profile) => profile.address === address);
  const deviceName = demo ? t('演示设备', 'Demo device') : activeProfile?.name ?? t('未选择设备', 'No device selected');
  const privateTitle = privatePageTitles[page]?.(t);
  const powerOperation = !demo && power.operation?.address === address ? power.operation : null;
  const showingPowerResult = page === 'power' && powerOperation !== null && !powerOperation.loginRequested;
  const gate = deviceGate({ device, page }, showingPowerResult);
  if (gate === 'select') {
    return <div className="screen">
      <PageHeader title={t('请选择设备', 'Select a device')} />
      <Card className="list-card"><PageLink to="devices" title={t('我的设备', 'My devices')} icon={<Router size={18} />} /></Card>
    </div>;
  }

  if (gate === 'read-only') {
    return <div className="screen">
      <PageHeader title={privateTitle ?? t('设备状态', 'Device status')} />
      <p className="hint-box">{t('此连接提供状态和诊断。设备管理请使用设备原有后台。', 'This connection provides status and diagnostics. Use the device’s existing admin page for management.')}</p>
      <Card className="list-card"><PageLink to="status" title={t('查看状态', 'View status')} icon={<CircleDot size={18} />} /></Card>
    </div>;
  }

  if (gate === 'login') {
    return <Connect key={`${page}:${address}:${sessionVersion}`} title={privateTitle ?? t('设备状态', 'Device status')} deviceName={deviceName}
      address={address ?? ''} authMode={device.authMode} backend={device.backend} error={device.sessionError} onConnect={device.connect} />;
  }

  return <DeviceRoute device={device} page={page} power={power} deviceName={deviceName}
    activeProfile={activeProfile} powerOperation={powerOperation} />;
}

function DeviceRoute({ device, page, power, deviceName, activeProfile, powerOperation }: DeviceViewProps & {
  deviceName: string;
  activeProfile?: ListedDevice;
  powerOperation: DeviceViewProps['power']['operation'];
}) {
  const { demo, address, sessionVersion } = device;
  const { locale } = useLocale();
  const failed = device.connection === 'error';
  const warnings = assessWarnings(device.dashboard, failed, locale);
  const recoveries = useWarningRecoveries(warnings);

  const selectDevice = async (profile: ListedDevice, signal: AbortSignal) => {
    await device.selectDevice(profile, signal);
    window.location.hash = routeHref('status');
  };

  switch (page) {
    case 'status':
      return <Status connection={device.connection} data={device.dashboard} clients={device.clients} history={device.history}
        updatedAt={device.updatedAt} error={device.error} demo={demo} deviceName={deviceName} activeProfile={activeProfile}
        backend={device.backend}
        warningContent={<TelemetryWarnings warnings={warnings} recoveries={recoveries} placement="status" />} />;
    case 'health':
      return <Health data={device.dashboard} updatedAt={device.updatedAt} failed={failed} demo={demo} backend={device.backend}
        warningContent={<TelemetryWarnings warnings={warnings} recoveries={recoveries} placement="health" />} />;
    case 'power':
      return <PowerPage {...power} operation={powerOperation} device={device} />;
    case 'charge':
      return <ChargePage demo={demo} />;
    case 'sms':
      return <Sms key={sessionVersion} demo={demo} />;
    case 'diagnostics':
      return <Diagnostics deviceName={deviceName} backend={device.backend} connection={device.connection} updatedAt={device.updatedAt}
        dashboard={device.dashboard} demo={demo}
        refresh={device.refresh} />;
    case 'management':
      return <Management warningContent={<TelemetryWarnings warnings={warnings} recoveries={recoveries} placement="management" />} />;
    case 'devices':
      return <DeviceProfiles address={address} hostname={device.deviceHostname} connection={device.connection}
        connectionError={device.error} demo={demo} onSelect={selectDevice} onClear={device.clearSelection} />;
    case 'appearance':
      return <Appearance />;
    case 'settings':
      return <Settings demo={demo} deviceName={deviceName} onDisconnect={device.disconnect}
        hasSession={device.hasSession} onDemo={device.connectDemo} />;
    default:
      return isDevicePage(page)
        ? <DeviceDetails key={`${page}:${sessionVersion}`} page={page} data={device.dashboard} clients={device.clients} backend={device.backend}
            demo={demo} address={address ?? ''} connection={device.connection} updatedAt={device.updatedAt}
            refresh={device.refresh} />
        : <SupportDetails page={page} data={device.dashboard} />;
  }
}
