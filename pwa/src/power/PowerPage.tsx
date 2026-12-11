import { Button } from '@magpie-ui/react';
import { localizeError } from '../api';
import { Card } from '../components';
import { useLocale, type Translate } from '../locale';
import { Limitation, PageHeader } from '../screens/PageParts';
import type { useDevice } from '../useDevice';
import type { usePowerOperation } from './usePowerOperation';

type PowerController = ReturnType<typeof usePowerOperation>;
type DeviceSession = Pick<ReturnType<typeof useDevice>,
  'connection' | 'dashboard' | 'demo' | 'disconnect' | 'error' | 'hasSession' | 'updatedAt'>;
type PowerAction = Parameters<PowerController['start']>[0];

function message(operation: NonNullable<PowerController['operation']>, t: Translate) {
  const reboot = operation.action === 'reboot';
  const actionZh = reboot ? '重启' : '关机';
  const actionEn = reboot ? 'restart' : 'shutdown';
  switch (operation.kind) {
    case 'submitting': return t(`正在提交${actionZh}请求。`, `Sending the ${actionEn} request.`);
    case 'waiting-for-offline':
      return operation.acknowledged
        ? t(`${actionZh}请求已提交，正在等待设备离线。`, `The ${actionEn} request was acknowledged. Waiting for the device to go offline.`)
        : t(`未收到${actionZh}回执，正在检测设备连接。`, `No acknowledgment for the ${actionEn} request. Checking the device connection.`);
    case 'waiting-for-recovery':
      return reboot
        ? t('设备连接已中断，正在等待重启后恢复。', 'The device connection was interrupted. Waiting for it to come back online.')
        : t('设备连接已中断。请在设备旁按电源键重新开机。', 'The device connection was interrupted. Press the physical power button on the device to turn it back on.');
    case 'recovered':
      return operation.acknowledged
        ? t('设备已恢复连接，已读取公开状态。', 'The device is back online. Its public status was read.')
        : t(`设备已恢复连接，仍无法确认${actionZh}请求是否执行。`, `The device is back online. The ${actionEn} could not be confirmed.`);
    case 'unknown':
      return !reboot && operation.observedOffline
        ? t('未能确认设备是否完成操作。请在设备旁按电源键重新开机。', 'The outcome could not be confirmed. Press the physical power button on the device to turn it back on.')
        : t('未能确认设备是否完成操作。请核对设备状态后再试。', 'The outcome could not be confirmed. Check the device before trying again.');
    case 'rejected':
      return `${t(`设备拒绝${actionZh}。 `, `The device rejected the ${actionEn} request. `)}${localizeError(operation.error, t, '')}`;
  }
}

function awaitingSession(operation: PowerController['operation'], device: DeviceSession) {
  if (!device.hasSession || device.demo) return false;
  const readAfter = operation && 'finishedAt' in operation ? operation.finishedAt : 0;
  return device.connection !== 'online' || device.dashboard?.access !== 'private'
    || device.updatedAt == null || device.updatedAt < readAfter;
}

export function PowerPage({ operation, pending, start, requestLogin, device }: PowerController & { device: DeviceSession }) {
  const { t } = useLocale();
  const { demo, hasSession } = device;
  const checkingSession = awaitingSession(operation, device);
  const sessionError = checkingSession && device.connection === 'error' ? device.error : null;
  const disabled = pending || checkingSession || demo || !hasSession;
  function confirm(action: PowerAction, prompt: string) {
    if (!disabled && window.confirm(prompt)) void start(action);
  }
  function relogin() {
    if (hasSession) device.disconnect();
    requestLogin();
  }

  return (
    <div className="screen">
      <PageHeader title={t('重启与关机', 'Restart and shutdown')} back="management" />
      <Card title={t('重启设备', 'Restart device')}>
        <p className="muted">{t('所有连接将短暂中断。设备重启后可能需要重新登录。', 'All connections will briefly drop. You may need to sign in again after the device restarts.')}</p>
        <Button className="subtle-button" variant="outline" type="button" disabled={disabled}
          onClick={() => confirm('reboot', t('重启 U60？所有连接将短暂中断。', 'Restart the U60? All connections will briefly drop.'))}>{t('重启设备', 'Restart device')}</Button>
      </Card>
      <Card title={t('关闭设备', 'Shut down device')}>
        <p className="muted">{t('会断开所有连接。需要在设备旁按下实体电源键才能重新开机。', 'This disconnects all connections. Press the physical power button on the device to turn it back on.')}</p>
        <Button className="subtle-button danger-text" variant="outline" type="button" disabled={disabled}
          onClick={() => confirm('shutdown', t('关闭 U60？关机后需要在设备旁按下实体电源键重新开机。', 'Shut down the U60? You must press the physical power button on the device to turn it back on.'))}>{t('关机', 'Shut down')}</Button>
      </Card>
      {demo && <Limitation label={t('演示模式', 'Demo mode')}>{t('连接真机后才可执行设备操作。', 'Connect to a device to use power controls.')}</Limitation>}
      <PowerFeedback operation={operation} checkingSession={checkingSession} sessionError={sessionError}
        pending={pending} hasSession={hasSession} relogin={relogin} />
    </div>
  );
}

function PowerFeedback({ operation, checkingSession, sessionError, pending, hasSession, relogin }: {
  operation: PowerController['operation'];
  checkingSession: boolean;
  sessionError: string | null;
  pending: boolean;
  hasSession: boolean;
  relogin: () => void;
}) {
  const { t } = useLocale();
  return (
    <>
      {operation && <p className={`hint-box ${operation.kind === 'rejected' || operation.kind === 'unknown' ? 'error' : ''}`}
        role="status">{message(operation, t)}</p>}
      {checkingSession && <p className={`hint-box ${sessionError ? 'error' : ''}`} role="status">
        {sessionError ? t(`无法核对管理登录状态。${sessionError}`, `Could not verify the management session. ${sessionError}`)
          : t('正在核对管理登录状态。', 'Checking the management session.')}
      </p>}
      {!pending && (!hasSession || sessionError) &&
        <Button className="primary" type="button" onClick={relogin}>{t('重新登录', 'Log in again')}</Button>}
    </>
  );
}
