import { LocalizedError, localizeError, useLocale } from '../locale';
import { Button, Checkbox, Input } from '@magpie-ui/react';
import { Router } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { Backend } from '../profiles';
import { Card } from '../components';
import { PageHeader, PageLink } from './PageParts';

export function Connect({
  title,
  deviceName,
  address,
  authMode,
  backend,
  error,
  onConnect,
}: {
  title: string;
  deviceName: string;
  address: string;
  authMode: 'openui' | 'zte' | null;
  backend: Backend;
  error: string | null;
  onConnect: (password: string, remember: boolean, signal: AbortSignal, username?: string) => Promise<void>;
}) {
  const { t } = useLocale();
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(false);
  const [busy, setBusy] = useState(false);
  const [localError, setLocalError] = useState<Error | null>(null);
  const attempt = useRef<AbortController | null>(null);
  useEffect(() => () => attempt.current?.abort(), []);

  return (
    <div className="screen">
      <PageHeader title={title} />
      <form className="card connect-card" onSubmit={async (event) => {
        event.preventDefault();
        if (attempt.current) return;
        const username = backend === 'datad' ? String(new FormData(event.currentTarget).get('username')).trim() : undefined;
        const controller = new AbortController();
        attempt.current = controller;
        const timeout = window.setTimeout(() => controller.abort(), 10_000);
        setBusy(true);
        setLocalError(null);
        try {
          await onConnect(password, remember, controller.signal, username);
        } catch (cause) {
          setLocalError(controller.signal.aborted ? new LocalizedError('登录超时，请重试', 'Sign-in timed out. Try again.')
            : cause instanceof Error ? cause : new LocalizedError('登录失败', 'Sign-in failed'));
        } finally {
          window.clearTimeout(timeout);
          attempt.current = null;
          setBusy(false);
        }
      }}>
        <h2>{t('登录设备', 'Sign in to the device')}</h2>
        <p className="muted small break-value">{deviceName} · {address}</p>
        {backend === 'datad' && <label className="field">
          <span>{t('原厂管理用户名', 'Original device admin username')}</span>
          <Input name="username" defaultValue="admin" autoComplete="username" required pattern="[^:]+" />
        </label>}
        <label className="field">
          <span>{(backend === 'datad' || authMode === 'zte') ? t('原厂管理密码', 'Original device admin password') : t('OpenUI 密码', 'OpenUI password')}</span>
          <Input type="password" value={password} onChange={(event) => setPassword(event.target.value)}
            autoComplete="current-password" required />
        </label>
        <label className="inline">
          <Checkbox checked={remember} onCheckedChange={(value) => setRemember(value === true)} />
          {t('记住此设备的登录', 'Remember sign-in for this device')}
        </label>
        {(localError || error) && <p className="hint-box error" role="alert">{localError ? localizeError(localError, t, '') : error}</p>}
        <Button type="submit" className="primary" disabled={busy}>{busy ? t('登录中…', 'Signing in…') : t('登录并继续', 'Sign in and continue')}</Button>
      </form>
      <Card className="list-card"><PageLink to="devices" title={t('切换设备', 'Switch device')} icon={<Router size={18} />} /></Card>
    </div>
  );
}
