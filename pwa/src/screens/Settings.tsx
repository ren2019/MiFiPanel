import { useLocale } from '../locale';
import { Button } from '@magpie-ui/react';
import { BookOpen, FlaskConical, Languages, LogOut, MessageSquare, Palette, Router, Shield } from 'lucide-react';
import { Card } from '../components';
import { PageHeader, PageLink } from './PageParts';

export function Settings({ demo, deviceName, onDisconnect, onDemo, hasSession }: {
  demo: boolean;
  deviceName: string;
  onDisconnect: () => void;
  onDemo: () => void;
  hasSession: boolean;
}) {
  const { t } = useLocale();
  return (
    <div className="screen">
      <PageHeader title={t("设置", "Settings")} />

      <section className="page-group">
        <h2>{t("设备", "Device")}</h2>
        <Card className="list-card">
          <PageLink to="devices" title={t("我的设备", "My devices")} icon={<Router size={18} />}
            subtitle={<span className="device-name" title={deviceName}>{t('当前', 'Current')} · {deviceName}</span>} />
          {hasSession && !demo && <button type="button" className="list-row danger" onClick={onDisconnect}>
            <LogOut size={18} /><div><strong>{t("退出当前设备登录", "Sign out of this device")}</strong></div>
          </button>}
        </Card>
      </section>

      <section className="page-group">
        <h2>{t("偏好", "Preferences")}</h2>
        <Card className="list-card preference-links">
          <PageLink to="appearance" title={t('外观', 'Appearance')} icon={<Palette size={18} />} />
          <PageLink to="language" title={t("语言", "Language")} icon={<Languages size={18} />} />
        </Card>
      </section>

      <section className="page-group">
        <h2>{t("帮助", "Help")}</h2>
        <Card className="list-card">
          <PageLink to="guide" title={t("新手引导", "Getting started")} icon={<BookOpen size={18} />} />
          <PageLink to="feedback" title={t("反馈与功能建议", "Feedback and feature requests")} icon={<MessageSquare size={18} />} />
          <PageLink to="privacy" title={t("隐私与本地数据", "Privacy and local data")} icon={<Shield size={18} />} />
        </Card>
      </section>

      <Button type="button" className="ghost" variant="ghost" onClick={demo ? onDisconnect : onDemo}>
        <FlaskConical size={16} /> {demo ? t("退出演示", "Exit demo") : t("查看演示数据", "View demo data")}
      </Button>
    </div>
  );
}
