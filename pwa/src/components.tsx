import { useLocale } from './locale';
import type { ReactNode } from 'react';
import { formatNumber, signalLabel } from './format';
import type { RatePoint } from './useDevice';
import type { ClientInfo } from './types';

export function Card({
  children,
  className = '',
  title,
  icon,
  action,
}: {
  children: ReactNode;
  className?: string;
  title?: string;
  icon?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <section className={`card ${className}`}>
      {(title || action) && (
        <header className="card-head">
          {title && (
            <span className="card-title">
              {icon}
              {title}
            </span>
          )}
          {action}
        </header>
      )}
      {children}
    </section>
  );
}

export function BatteryRing({ percent }: { percent: number | null }) {
  const { locale } = useLocale();
  const value = percent ?? 0;
  const radius = 54;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - value / 100);
  return (
    <div className="battery-ring">
      <svg viewBox="0 0 128 128" aria-hidden="true">
        <circle className="ring-track" cx="64" cy="64" r={radius} />
        <circle
          className="ring-value"
          cx="64"
          cy="64"
          r={radius}
          strokeDasharray={circumference}
          strokeDashoffset={offset}
        />
      </svg>
      <div className="battery-ring-label">
        <strong>{percent == null ? '—' : formatNumber(percent, locale, 0)}</strong>
        <span>%</span>
      </div>
    </div>
  );
}

export function Sparkline({
  points,
  field,
  height = 48,
}: {
  points: RatePoint[];
  field: 'rx' | 'tx';
  height?: number;
}) {
  const width = 220;
  const values = points.map((p) => p[field]);
  const max = Math.max(1, ...values.map((value) => value ?? 0));
  const step = values.length > 1 ? width / (values.length - 1) : width;
  const path = values
    .map((v, i) => v == null ? '' :
      `${values[i - 1] == null ? 'M' : 'L'}${(i * step).toFixed(1)},${(height - (v / max) * (height - 6) - 3).toFixed(1)}`)
    .join(' ');
  return (
    <svg className="sparkline" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-hidden="true">
      <path d={path} />
    </svg>
  );
}

export function SignalBars({ rsrp }: { rsrp?: number | null }) {
  const { t } = useLocale();
  const { level } = signalLabel(rsrp);
  return (
    <span className="signal-bars" aria-label={t(`信号 ${level}/4`, `Signal ${level}/4`)}>
      {[1, 2, 3, 4].map((n) => (
        <i key={n} className={rsrp != null && n <= Math.max(1, level) ? 'on' : ''} style={{ height: `${n * 4 + 4}px` }} />
      ))}
    </span>
  );
}

export function ClientsList({ clients }: { clients: ClientInfo[] }) {
  const { locale, t } = useLocale();
  return (
    <ul className="clients">
      {clients.map((client) => (
        <li key={JSON.stringify([client.mac, client.ip, client.hostname, client.band])}>
          <div><strong>{client.hostname ?? t('未知设备', 'Unknown device')}</strong><span className="muted small">{[client.ip, client.band].filter(Boolean).join(' · ')}</span></div>
          {client.signal != null && <span className="chip">{formatNumber(client.signal, locale)} dBm</span>}
        </li>
      ))}
      {clients.length === 0 && <li className="muted small">{t('暂无连入设备数据', 'No connected-device data')}</li>}
    </ul>
  );
}

export function Stat({
  label,
  value,
  hint,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
}) {
  return (
    <div className="stat">
      <span className="stat-label">{label}</span>
      <strong className="stat-value">{value}</strong>
      {hint && <span className="stat-hint">{hint}</span>}
    </div>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { id: T; label: string }[];
  onChange: (id: T) => void;
}) {
  return (
    <div className="segmented" role="tablist">
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          role="tab"
          aria-selected={option.id === value}
          className={option.id === value ? 'active' : ''}
          onClick={() => onChange(option.id)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
