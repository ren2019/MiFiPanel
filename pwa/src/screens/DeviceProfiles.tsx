import { LocalizedError, localizeError, useLocale } from '../locale';
import {
  Button, Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle,
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, Input,
} from '@magpie-ui/react';
import { Ellipsis, Plus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { forgetDeviceLogin, getAddress, parseAddress } from '../api';
import { Card } from '../components';
import { graphemes, matchesDeviceProfile, parseAvatarCharacter, parseBackend, readProfiles, removeProfile, saveProfile, type ListedDevice } from '../profiles';
import type { ConnectionState } from '../types';
import { DeviceAvatar } from './DeviceAvatar';
import { PageHeader } from './PageParts';

const deviceNameLimit = 16;
const addDeviceButtonId = 'add-device-button';
type DeviceDialog = { kind: 'add' }
  | { kind: 'edit'; device: ListedDevice; avatar: string | null }
  | { kind: 'remove'; device: ListedDevice };

export function DeviceProfiles({ address, hostname, connection, connectionError, demo, onSelect, onClear }: {
  address: string | null;
  hostname?: string;
  connection: ConnectionState;
  connectionError: string | null;
  demo: boolean;
  onSelect: (profile: ListedDevice, signal: AbortSignal) => Promise<void>;
  onClear: () => void;
}) {
  const { locale, t } = useLocale();
  const readingLabels: Record<ConnectionState, string> = {
    online: t('可读取', 'Reachable'),
    connecting: t('读取中', 'Reading'),
    error: t('读取失败', 'Read failed'),
    disconnected: t('等待读取', 'Waiting for a reading'),
  };
  const profiles = readProfiles(address, hostname, locale);
  const defaultAddress = profiles[0]?.address;
  const selected = demo ? undefined : profiles.find((profile) => profile.address === address);
  const listed = selected ? [selected, ...profiles.filter((profile) => profile !== selected)] : profiles;
  const [dialog, setDialog] = useState<DeviceDialog | null>(null);
  const [formError, setFormError] = useState<{ cause: unknown; fallback: [string, string] } | null>(null);
  const [switching, setSwitching] = useState<ListedDevice | null>(null);
  const [failure, setFailure] = useState<{ profile: ListedDevice; cause: unknown } | null>(null);
  const request = useRef<AbortController | null>(null);
  const manageButtons = useRef(new Map<string, HTMLButtonElement>());
  useEffect(() => () => request.current?.abort(), []);

  function openDialog(next: DeviceDialog) {
    setFormError(null);
    setDialog(next);
  }

  async function switchTo(target: ListedDevice) {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setSwitching(target);
    setFailure(null);
    try {
      await onSelect(target, AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]));
    } catch (error) {
      if (controller.signal.aborted) return;
      setFailure({ profile: target, cause: error instanceof DOMException && error.name === 'TimeoutError'
        ? new LocalizedError('读取超时，请检查地址和网络。', 'Reading timed out. Check the address and network.')
        : error });
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setSwitching(null);
    }
  }

  function saveDevice(data: FormData, draft: Extract<DeviceDialog, { kind: 'add' | 'edit' }>) {
    try {
      const previous = draft.kind === 'edit' ? draft.device : undefined;
      const next = parseAddress(String(data.get('address') ?? ''));
      const backend = parseBackend(data.get('backend'));
      const name = String(data.get('name') ?? '').trim();
      const unchangedName = name === (previous?.customName?.trim() ?? '');
      if (!unchangedName && name && graphemes(name).length > deviceNameLimit) {
        throw new LocalizedError(`设备名称最多 ${deviceNameLimit} 个字符，请缩短后再保存。`, `Use at most ${deviceNameLimit} characters for the device name.`);
      }
      const avatarDraft = draft.kind === 'edit' ? draft.avatar : null;
      const avatar = parseAvatarCharacter(avatarDraft);
      if (avatarDraft !== null && !avatar) {
        throw new LocalizedError('请输入一个可见字符，例如「旅」或「📶」。', 'Enter one visible character, such as “T” or “📶”.');
      }
      const activeAddress = getAddress();
      saveProfile({
        address: next,
        name: unchangedName ? previous?.customName : name || undefined,
        avatar,
        backend: backend === 'openui' ? undefined : backend,
      }, { activeAddress, hostname, source: previous });
      if (previous && (previous.address !== next || previous.backend !== backend)) {
        forgetDeviceLogin({ address: previous.address, deselect: true });
        if (previous.address !== next) forgetDeviceLogin({ address: next, deselect: false });
        if (previous.address === activeAddress) onClear();
      }
      setFailure(null);
      setDialog(null);
    } catch (error) {
      setFormError({ cause: error, fallback: ['无法保存设备。', 'Could not save the device.'] });
    }
  }

  function removeDevice(profile: ListedDevice) {
    try {
      const activeAddress = getAddress();
      removeProfile(profile, activeAddress);
      forgetDeviceLogin({ address: profile.address, deselect: true });
      if (profile.address === activeAddress) onClear();
      setFailure(null);
      setDialog(null);
    } catch (error) {
      setFormError({ cause: error, fallback: ['无法移除设备。', 'Could not remove the device.'] });
    }
  }

  const formMessage = formError && localizeError(formError.cause, t, t(...formError.fallback));
  return (
    <div className="screen">
      <PageHeader title={t("我的设备", "My devices")} back="settings" action={
        <Button id={addDeviceButtonId} className="subtle-button" variant="outline" type="button" disabled={switching !== null}
          onClick={() => openDialog({ kind: 'add' })}><Plus size={17} aria-hidden="true" /> {t('添加设备', 'Add device')}</Button>
      } />
      {address === null && profiles.length > 0 && <p className="muted small">{t("请选择要连接的设备。", "Select the device you want to connect to.")}</p>}
      {failure && !profiles.some((profile) => matchesDeviceProfile(profile, failure.profile)) &&
        <p className="hint-box error" role="alert">{localizeError(failure.cause, t, t('无法读取设备状态。', 'Could not read device status.'))}</p>}
      {profiles.length === 0 ? <Card className="empty-state"><p className="muted">{t("还没有保存的设备。", "No saved devices yet.")}</p></Card> : (
        <Card className="list-card">
          {listed.map((profile) => {
            const current = profile === selected;
            const error = failure && matchesDeviceProfile(profile, failure.profile) ? localizeError(failure.cause, t, t('无法读取设备状态。', 'Could not read device status.')) : current ? connectionError : null;
            return <div key={profile.address} className="list-row device-profile">
              <DeviceAvatar profile={profile} />
              <div>
                <strong className="device-name" title={profile.name}>{profile.name}</strong>
                {profile.name !== profile.address && <span className="muted small">{profile.address}</span>}
                {profile.address === defaultAddress && <span className="muted small">{t("默认设备", "Default device")}</span>}
                {current && <span className="muted small" role="status">{t('当前设备', 'Current device')} · {readingLabels[connection]}</span>}
                {switching && matchesDeviceProfile(profile, switching) &&
                  <span className="muted small" role="status">{t("正在读取…", "Reading…")}</span>}
                {error && <span className="small danger-text" role="alert">{error}</span>}
              </div>
              <span className="device-profile-actions">
                {(!current || connection === 'error') && <Button className="subtle-button" variant="outline" type="button"
                  aria-label={`${error ? t("重试连接", "Retry connection to") : t("切换到", "Switch to")} ${profile.name}`} disabled={switching !== null}
                  onClick={() => void switchTo(profile)}>{error ? t("重试", "Retry") : t("切换", "Switch")}</Button>}
                <DropdownMenu modal={false}>
                  <DropdownMenuTrigger asChild ref={(button) => {
                    if (button) manageButtons.current.set(profile.address, button);
                    else manageButtons.current.delete(profile.address);
                  }}>
                    <Button className="icon-button" variant="ghost" size="icon" type="button" disabled={switching !== null}
                      aria-label={t(`管理 ${profile.name}`, `Manage ${profile.name}`)}><Ellipsis size={18} aria-hidden="true" /></Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onSelect={() => openDialog({ kind: 'edit', device: profile, avatar: profile.avatar ?? null })}>{t("编辑", "Edit")}</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => openDialog({ kind: 'remove', device: profile })}>{t("移除", "Remove")}</DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </span>
            </div>;
          })}
        </Card>
      )}
      <Dialog open={dialog !== null} onOpenChange={(open) => { if (!open) setDialog(null); }}>
        {dialog && <DialogContent className="device-dialog" closeLabel={t("关闭", "Close")} onCloseAutoFocus={(event) => {
          event.preventDefault();
          const trigger = dialog.kind === 'add' ? null : manageButtons.current.get(dialog.device.address);
          (trigger?.isConnected ? trigger : document.getElementById(addDeviceButtonId))?.focus();
        }}>
          {dialog.kind === 'remove' ? <>
            <DialogTitle>{t("移除设备", "Remove device")}</DialogTitle>
            <DialogDescription className="break-value">{t(`移除「${dialog.device.name}」会清除此浏览器中的设备记录和登录信息。`, `Removing “${dialog.device.name}” clears its saved device record and sign-in from this browser.`)}</DialogDescription>
            {formMessage && <p className="hint-box error" role="alert">{formMessage}</p>}
            <div className="detail-actions">
              <DialogClose asChild><Button className="subtle-button" variant="outline" type="button">{t("取消", "Cancel")}</Button></DialogClose>
              <Button className="primary" variant="destructive" type="button" onClick={() => removeDevice(dialog.device)}>{t("移除设备", "Remove device")}</Button>
            </div>
          </> : <>
            <DialogTitle>{dialog.kind === 'edit' ? t("编辑设备", "Edit device") : t("添加设备", "Add device")}</DialogTitle>
            <DialogDescription>{t("保存 API 地址，便于下次切换。", "Save the API address so you can switch to this device later.")}</DialogDescription>
            <form className="device-dialog-form" onSubmit={(event) => {
              event.preventDefault();
              saveDevice(new FormData(event.currentTarget), dialog);
            }}>
              <label className="field"><span>{t("API 地址", "API address")}</span>
                <Input name="address" defaultValue={dialog.kind === 'edit' ? dialog.device.address : ''}
                  required spellCheck={false} placeholder={t("/api 或 https://hotspot.example/api", "/api or https://hotspot.example/api")} />
              </label>
              <label className="field"><span>{t('设备后端', 'Device backend')}</span>
                <select name="backend" defaultValue={dialog.kind === 'edit' ? dialog.device.backend : 'openui'}>
                  <option value="openui">{t('OpenUI（免登录首页）', 'OpenUI (public status)')}</option>
                  <option value="openui-login">{t('OpenUI（登录后只读）', 'OpenUI (signed-in, read-only)')}</option>
                  <option value="datad">{t('TopFlow · zwrt-datad（只读）', 'TopFlow · zwrt-datad (read-only)')}</option>
                </select>
              </label>
              <div className="field">
                <label className="field" htmlFor="device-name"><span>{t("设备名称（可选）", "Device name (optional)")}</span>
                  <Input id="device-name" name="name" aria-describedby="device-name-limit"
                    defaultValue={dialog.kind === 'edit' ? dialog.device.customName ?? '' : ''} />
                </label>
                <small className="muted small" id="device-name-limit">{t(`最多 ${deviceNameLimit} 个字符`, `Up to ${deviceNameLimit} characters`)}</small>
              </div>
              {dialog.kind === 'edit' && <div className="field">
                <label className="field"><span>{t("头像字符", "Avatar character")}</span>
                  <Input value={dialog.avatar ?? ''} spellCheck={false}
                    placeholder={t("默认头像", "Default avatar")}
                    onChange={(event) => setDialog({ ...dialog, avatar: event.currentTarget.value })} />
                </label>
                <div className="detail-actions">
                  <small className="muted small">{t("输入一个可见字符", "Use one visible character")}</small>
                  <Button className="subtle-button" variant="outline" type="button" disabled={dialog.avatar === null}
                    onClick={() => { setDialog({ ...dialog, avatar: null }); setFormError(null); }}>{t("恢复默认", "Restore default")}</Button>
                </div>
              </div>}
              {formMessage && <p className="hint-box error break-value" role="alert">{formMessage}</p>}
              <div className="detail-actions">
                <DialogClose asChild><Button className="subtle-button" variant="outline" type="button">{t("取消", "Cancel")}</Button></DialogClose>
                <Button className="primary" type="submit">{t("保存设备", "Save device")}</Button>
              </div>
            </form>
          </>}
        </DialogContent>}
      </Dialog>
    </div>
  );
}
