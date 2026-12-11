import { useLocale } from '../locale';
import { ArrowLeft, ChevronRight } from 'lucide-react';
import type { ReactNode } from 'react';
import { routeHref, type Route } from '../routes';

export function PageHeader({ title, back, action }: { title: string; back?: Route; action?: ReactNode }) {
  const { t } = useLocale();
  return (
    <header className="detail-head">
      <div>
        {back && <a className="back-link" href={routeHref(back)}><ArrowLeft size={14} /> {t('返回', 'Back')}</a>}
        <h1>{title}</h1>
      </div>
      {action}
    </header>
  );
}

export function PageLink({ to, title, subtitle, icon, badge }: {
  to: Route;
  title: string;
  subtitle?: ReactNode;
  icon: ReactNode;
  badge?: string;
}) {
  return (
    <a className="list-row page-link" href={routeHref(to)}>
      {icon}
      <div>
        <strong>{title}</strong>
        {subtitle && <span className="muted small">{subtitle}</span>}
      </div>
      {badge && <span className="chip limit-chip">{badge}</span>}
      <ChevronRight className="chev" size={16} aria-hidden="true" />
    </a>
  );
}

export function MetricLink({ to, children }: { to: Route; children: ReactNode }) {
  return <a className="metric-link" href={routeHref(to)}>{children}<ChevronRight size={13} aria-hidden="true" /></a>;
}

export function Limitation({ label, children }: { label?: string; children: ReactNode }) {
  const { t } = useLocale();
  return <aside className="limitation"><strong>{label ?? t('当前受限', 'Current limitation')}</strong><p>{children}</p></aside>;
}
