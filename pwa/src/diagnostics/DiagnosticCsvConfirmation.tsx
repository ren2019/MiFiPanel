import { useLocale } from '../locale';
import { formatClock, formatNumber } from '../format';
import { Button } from '@magpie-ui/react';
import { useEffect, useId, useRef } from 'react';
import type { DiagnosticCsvSnapshot } from './diagnosticCsv';
import './diagnosticCsv.css';

interface DiagnosticCsvConfirmationProps {
  snapshot: DiagnosticCsvSnapshot;
  onClose: () => void;
}

function TimeRange({ from, to }: DiagnosticCsvSnapshot['window']) {
  const { locale, t } = useLocale();
  const sameDay = from.slice(0, 10) === to.slice(0, 10);
  const offsetChanged = from.slice(-6) !== to.slice(-6);
  const startClock = formatClock(Date.parse(from), locale);
  const endClock = formatClock(Date.parse(to), locale);
  const dateFormat = new Intl.DateTimeFormat(locale, { dateStyle: 'medium' });
  const startDate = dateFormat.format(Date.parse(from));
  const endDate = dateFormat.format(Date.parse(to));

  if (sameDay && !offsetChanged) {
    return <span className="diag-csv-times">
      <time dateTime={from}>
        <span className="diag-csv-date">{startDate}</span>{startClock}
      </time>{t(' 至 ', ' to ')}<time dateTime={to}>{endClock}</time>
    </span>;
  }

  return <span className="diag-csv-times">
    <time className="diag-csv-date" dateTime={from}>
      {startDate} {startClock}{offsetChanged && ` ${from.slice(-6)}`}
    </time>
    <time className="diag-csv-date" dateTime={to}>
      {t('至', 'to')} {endDate} {endClock}{offsetChanged && ` ${to.slice(-6)}`}
    </time>
  </span>;
}

export function DiagnosticCsvConfirmation({ snapshot, onClose }: DiagnosticCsvConfirmationProps) {
  const { locale, t } = useLocale();
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
  }, []);

  function download() {
    const link = document.createElement('a');
    const url = URL.createObjectURL(new Blob([snapshot.csv], { type: 'text/csv;charset=utf-8' }));
    link.href = url;
    link.download = snapshot.fileName;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    dialog.current?.close();
  }

  return (
    <dialog ref={dialog} className="diag-csv" aria-labelledby={title} onClose={onClose}>
      <div className="diag-csv-content">
        <h2 id={title}>{t('导出诊断 CSV', 'Export diagnostics CSV')}</h2>
        <p>{snapshot.simulated && t('演示数据。', 'Demo data. ')}{t('包含窗口内全部十项指标和会话事件。', 'Includes all ten metrics and session events in the selected window.')}</p>
        <dl>
          <div><dt>{t('所选窗口', 'Selected window')}</dt><dd>{t(`${formatNumber(snapshot.minutes, locale)} 分钟`, `${formatNumber(snapshot.minutes, locale)} min`)}<TimeRange {...snapshot.window} /></dd></div>
          <div><dt>{t('实际覆盖', 'Actual coverage')}</dt><dd>{snapshot.coverage ? <TimeRange {...snapshot.coverage} /> : t('窗口内无样本', 'No samples in this window')}</dd></div>
          <div><dt>{t('所选无线频段', 'Selected radio band')}</dt><dd>{snapshot.band ? `NR ${snapshot.band}` : t('未选定频段', 'No band selected')}</dd></div>
          <div><dt>{t('本地时区', 'Local time zone')}</dt><dd>{snapshot.timeZone}</dd></div>
        </dl>
      </div>
      <form method="dialog" className="diag-csv-actions">
        <Button className="ghost" variant="ghost" type="submit" autoFocus>{t('取消', 'Cancel')}</Button>
        <Button className="primary" type="button" onClick={download}>{t('下载 CSV', 'Download CSV')}</Button>
      </form>
    </dialog>
  );
}
