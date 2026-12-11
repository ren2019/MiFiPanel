import { useLocale, type Locale, type Translate } from '../locale';
import { carrierRoleLabel, formatClock, formatNumber } from '../format';
import { Button, NativeSelect, ToggleGroup, ToggleGroupItem } from '@magpie-ui/react';
import { useMemo, useState } from 'react';
import { ChevronRight, Download, Pause, Play, RefreshCw } from 'lucide-react';
import { routeHref } from '../routes';
import { PageHeader } from '../screens/PageParts';
import type { ConnectionState } from '../types';
import { comparable, sampleTone, type ChartRange } from './diagnosticChart';
import { DiagnosticPlot } from './DiagnosticPlot';
import {
  diagnosticMetrics, diagnosticRange, diagnosticSample, diagnosticSeries, diagnosticWindows, isRadioMetric,
  type DiagnosticEvent, type DiagnosticHistory, type DiagnosticMetric, type DiagnosticSample, type DiagnosticWindow,
} from './history';
import './diagnosticView.css';

type Playback =
  | { mode: 'live' }
  | { mode: 'paused'; history: DiagnosticHistory; end: number; cursor: number | null; eventId: string | null };

export interface DiagnosticWindowSelection {
  range: ChartRange;
  minutes: DiagnosticWindow;
  band: string | null;
  history: DiagnosticHistory;
}

interface DiagnosticViewProps {
  history: DiagnosticHistory;
  deviceName: string;
  connection: ConnectionState;
  wan: boolean | null;
  refresh: () => Promise<void>;
  demo?: boolean;
  onExport?: (selection: DiagnosticWindowSelection) => void;
}

const metricKeys = Object.keys(diagnosticMetrics).filter((key): key is DiagnosticMetric =>
  Object.hasOwn(diagnosticMetrics, key));
const connectionLabels: Record<ConnectionState, [string, string]> = {
  online: ['热点可达', 'Hotspot reachable'],
  connecting: ['正在连接热点', 'Connecting to hotspot'],
  error: ['热点读取失败', 'Could not read hotspot'],
  disconnected: ['热点未连接', 'Hotspot disconnected'],
};
const toneLabels: Record<'good' | 'fair' | 'poor', [string, string]> = {
  good: ['正常', 'Normal'], fair: ['需要注意', 'Needs attention'], poor: ['异常', 'Abnormal'],
};
const sourceLabels = { battery: ['电池', 'Battery'], wan: ['整机 WAN', 'Device WAN'], radio: ['无线', 'Radio'], modem: ['基带', 'Modem'], cpu: ['整机 CPU', 'Device CPU'] } as const;

function readingText(sample: DiagnosticSample | undefined, locale: Locale, t: Translate) {
  if (sample?.quality === 'unsupported') return t("不可用", "Unavailable");
  if (sample?.value == null) return '—';
  const unit = diagnosticMetrics[sample.metric].unit;
  return `${sample.value.toLocaleString(locale, { maximumFractionDigits: 2 })}${unit === '%' ? '' : ' '}${unit}`;
}

function timestamp(at: number, locale: Locale) {
  return <time dateTime={new Date(at).toISOString()}>{formatClock(at, locale)}</time>;
}

function readingMeta(sample: DiagnosticSample | undefined, metric: DiagnosticMetric, locale: Locale, t: Translate) {
  const [chinese, english] = sourceLabels[diagnosticMetrics[metric].source];
  const source = t(chinese, english);
  if (!sample || sample.quality === 'missing') return <>{source} · {t('采集缺测', 'No sample')}</>;
  if (sample.quality === 'unsupported') {
    return <>{source} · {isRadioMetric(metric) ? t("NR 载波不可用", "NR carrier unavailable") : t("设备不支持此读数", "Device does not support this reading")}</>;
  }
  if (sample.quality === 'stale') {
    const ageMs = sample.sourceAgeMs ?? (sample.sampledAt == null ? null : sample.observedAt - sample.sampledAt);
    const age = ageMs == null ? null : Math.max(0, Math.round(ageMs / 1000));
    return <>{source} · {t('旧值', 'Out of date')}{age != null && ` · ${new Intl.RelativeTimeFormat(locale).format(-age, 'second')}`}{sample.sampledAt != null && <> · {timestamp(sample.sampledAt, locale)}</>}</>;
  }
  const tone = sampleTone(sample);
  return <>{tone !== 'neutral' && <><span data-tone={tone}>{t(...toneLabels[tone])}</span> · </>}{source} · {sample.sampledAt == null ? <>{t('采样时刻未知 · 观测', 'Sample time unknown · Observed at')} {timestamp(sample.observedAt, locale)}</>
    : <>{t('采样', 'Sampled at')} {timestamp(sample.sampledAt, locale)}</>}</>;
}

function readingNote(sample: DiagnosticSample | undefined, t: Translate) {
  if (sample?.quality !== 'valid') return null;
  if (sample.metric === 'battery-power') {
    if (sample.batteryState === 'charging') return t("充入电池", "Charging battery");
    if (sample.batteryState === 'discharging') return sampleTone(sample) === 'poor' ? t("电池放电 · 高消耗（试行）", "Discharging · High draw (experimental)") : t("电池放电", "Discharging");
  }
  if (sample.metric === 'cpu') return sampleTone(sample) === 'poor' ? t("采样区间高占用", "High CPU usage during sample") : t("整机采样区间", "Device CPU usage during sample");
  return null;
}

function carrierLabel(sample: DiagnosticSample | undefined, t: Translate) {
  const carrier = sample?.carrier;
  return carrier ? `NR ${carrier.band} ${carrierRoleLabel(carrier.role, t)} · PCI ${carrier.pci ?? '—'} · ARFCN ${carrier.channel ?? '—'}` : null;
}

export function DiagnosticView({ history, deviceName, connection, wan, refresh, demo, onExport }: DiagnosticViewProps) {
  const { locale, t } = useLocale();
  const [metric, setMetric] = useState<DiagnosticMetric>('battery');
  const [minutes, setMinutes] = useState<DiagnosticWindow>(15);
  const [band, setBand] = useState<string | null>(null);
  const [playback, setPlayback] = useState<Playback>({ mode: 'live' });
  const [windowMoved, setWindowMoved] = useState(false);
  const latest = history.frames.at(-1);
  const liveEnd = latest?.observedAt ?? 0;
  const liveRange = diagnosticRange(liveEnd, minutes);
  const paused = playback.mode === 'paused';
  const chartHistory = paused ? playback.history : history;
  const end = paused ? playback.end : liveEnd;
  const range = diagnosticRange(end, minutes);
  const frames = chartHistory.frames.filter((frame) => frame.observedAt >= range.from && frame.observedAt <= range.to);
  const bands = [...new Set(chartHistory.frames.flatMap((frame) => frame.radio.carriers.map((carrier) => carrier.band)))];
  const chartLatest = chartHistory.frames.at(-1);
  const latestPrimary = chartLatest && diagnosticSample(chartLatest, 'sinr').carrier;
  const mainBand = band ?? latestPrimary?.band ?? bands[0] ?? null;
  const cursor = paused ? playback.cursor : null;
  const selectedFrame = frames.find((frame) => frame.observedAt === cursor) ?? frames.at(-1);
  const mainReading = selectedFrame && diagnosticSample(selectedFrame, metric, mainBand);
  const [metricNameZh, metricNameEn] = diagnosticMetrics[metric].label;
  const series = diagnosticSeries(frames, metric, mainBand);
  const events = chartHistory.events.filter((event) => event.observedAt >= range.from && event.observedAt <= range.to);
  const earlier = history.events.filter((event) => event.observedAt < range.from);
  const retainedTimes = new Set(history.frames.map(({ observedAt }) => observedAt));
  const liveCards = useMemo(() => {
    const liveFrames = history.frames.filter((frame) => frame.observedAt >= liveRange.from);
    return metricKeys.map((key) => ({ key, data: diagnosticSeries(liveFrames, key) }));
  }, [history.frames, liveRange.from]);
  const selectedEvent = paused ? events.find(({ id }) => id === playback.eventId) : undefined;
  const coverageStart = frames[0]?.observedAt;
  const coverageEnd = frames.at(-1)?.observedAt;
  const wanText = wan === null ? t("移动网络状态未知", "Cellular status unknown") : wan ? t("移动网络已连接", "Cellular connected") : t("移动网络未连接", "Cellular disconnected");

  function selectWindow(next: DiagnosticWindow) {
    setMinutes(next);
    if (paused && cursor != null && cursor < diagnosticRange(end, next).from) {
      setPlayback({ ...playback, cursor: null, eventId: null });
      setWindowMoved(true);
    } else {
      setWindowMoved(false);
    }
  }

  function jump(event: DiagnosticEvent) {
    if (events.some(({ id }) => id === event.id)) {
      setPlayback({ mode: 'paused', history: chartHistory, end, cursor: event.observedAt, eventId: event.id });
    } else if (retainedTimes.has(event.observedAt)) {
      const wider = diagnosticWindows.find((window) => diagnosticRange(liveEnd, window).from <= event.observedAt);
      if (wider && wider > minutes) setMinutes(wider);
      setPlayback({ mode: 'paused', history, end: liveEnd, cursor: event.observedAt, eventId: event.id });
    }
    setWindowMoved(false);
  }

  return (
    <div className="screen diagnostic-view">
      <PageHeader title={t("实时诊断", "Live diagnostics")} action={onExport && <Button className="diag-button" variant="outline" type="button" disabled={!latest}
        aria-haspopup="dialog" onClick={() => onExport({ history: chartHistory, range, minutes, band: mainBand })}>
        <Download size={15} aria-hidden="true" /> {t("导出 CSV", "Export CSV")}
      </Button>} />
      <div>
        <div className="diag-context">
          <span className="diag-meta" title={deviceName}>{deviceName}{demo && t(" · 演示读数", " · Demo readings")}</span>
          <a className="diag-link" href={routeHref('connection')}>{t("网络检查", "Network check")} <ChevronRight size={15} aria-hidden="true" /></a>
        </div>
        <p className="diag-meta diag-connectivity">
          <span data-tone={connection === 'online' ? 'good' : connection === 'error' ? 'poor' : undefined}>
            {t(...connectionLabels[connection])}
          </span> · <span data-tone={wan === true ? 'good' : wan === false ? 'poor' : undefined}>{wanText}</span> · {t('公网未探测', 'Internet not tested')}
        </p>
      </div>

      <ToggleGroup className="diag-windows" type="single" aria-label={t("时间窗口", "Time window")}
        value={String(minutes)} onValueChange={(value) => {
          const selected = diagnosticWindows.find((window) => String(window) === value);
          if (selected !== undefined) selectWindow(selected);
        }}>
        {diagnosticWindows.map((window) => <ToggleGroupItem key={window} value={String(window)}>
          {t(`${formatNumber(window, locale)} 分钟`, `${formatNumber(window, locale)} min`)}
        </ToggleGroupItem>)}
      </ToggleGroup>

      <section id="diagnostic-main" className="card diag-main" aria-labelledby="diagnostic-title">
        <div className="diag-head">
          <h2 id="diagnostic-title">{t(metricNameZh, metricNameEn)}</h2>
          <div className="diag-controls">
            <Button className="diag-button" variant="outline" type="button" disabled={!latest} onClick={() => {
              setPlayback(paused ? { mode: 'live' } : { mode: 'paused', history, end: liveEnd, cursor: null, eventId: null });
              setWindowMoved(false);
            }}>{paused ? <Play size={14} aria-hidden="true" /> : <Pause size={14} aria-hidden="true" />}
              {paused ? t("继续", "Resume live") : t("暂停", "Pause chart")}</Button>
            {paused && <Button className="diag-button" variant="outline" type="button" disabled={!latest}
              aria-label={t("刷新主图至最新读数", "Update chart to the latest readings")} onClick={() => {
                setPlayback({ mode: 'paused', history, end: liveEnd, cursor: null, eventId: null });
                setWindowMoved(false);
              }}><RefreshCw size={14} aria-hidden="true" /> {t('刷新', 'Update chart')}</Button>}
          </div>
        </div>
        <div className="diag-reading">
          <strong data-tone={mainReading && sampleTone(mainReading)}>{readingText(mainReading, locale, t)}</strong>
          {isRadioMetric(metric) && bands.length > 0 && (
            <NativeSelect aria-label={t("主图载波", "Main chart carrier")} value={mainBand ?? ''} onChange={(event) => setBand(event.target.value)}>
              {band && !bands.includes(band) && <option value={band}>NR {band}{t('（不可用）', ' (unavailable)')}</option>}
              {bands.map((item) => <option key={item} value={item}>NR {item}</option>)}
            </NativeSelect>
          )}
        </div>
        <p className="diag-meta">{readingMeta(mainReading, metric, locale, t)}</p>
        {carrierLabel(mainReading, t) && <p className="diag-meta">{carrierLabel(mainReading, t)}</p>}
        {isRadioMetric(metric) && mainReading?.quality === 'unsupported' && selectedFrame?.radio.mode && (
          <p className="diag-meta">{t("当前制式", "Current network type")} · {selectedFrame.radio.mode}</p>
        )}
        {readingNote(mainReading, t) && <p className="diag-meta">{readingNote(mainReading, t)}</p>}
        {windowMoved && <p className="diag-notice" role="status">
          {t('原回看时刻超出所选窗口，已移到窗口尾部', 'The previous cursor time is outside this window. The cursor moved to the end.')}
        </p>}
        <DiagnosticPlot metric={metric} series={series} range={range} showAxis={frames.length > 0} cursor={cursor ?? undefined}
          eventTrack={{ events, selectedId: selectedEvent?.id, onSelect: jump }} />
        {coverageStart != null && coverageEnd != null ? (
          <p className="diag-meta">{t("实际覆盖", "Actual coverage")} · {timestamp(coverageStart, locale)}–{timestamp(coverageEnd, locale)}</p>
        ) : <p className="diag-meta">{t("等待首次诊断读数", "Waiting for the first diagnostic reading")}</p>}
        <input className="diag-slider" type="range" aria-label={t('主图时间光标', 'Main chart time cursor')}
          aria-valuetext={selectedFrame ? formatClock(selectedFrame.observedAt, locale) : t("暂无样本", "No samples")}
          min={0} max={Math.max(0, frames.length - 1)} value={selectedFrame ? frames.indexOf(selectedFrame) : 0}
          disabled={frames.length < 2} onChange={(event) => {
            setPlayback({ mode: 'paused', history: chartHistory, end, cursor: frames[Number(event.target.value)].observedAt, eventId: null });
            setWindowMoved(false);
          }} />
        {metric === 'battery-power' && <p className="diag-meta">{t("零线区分充放电 · 充电侧为中性色", "The zero line separates charging from discharging. Charging is shown in a neutral color.")}</p>}
        {selectedEvent && <p className="diag-notice" role="status">{t("事件观察于", "Event observed at")} {timestamp(selectedEvent.observedAt, locale)} · {t(selectedEvent.label, selectedEvent.englishLabel)}</p>}
        {earlier.length > 0 && <details className="diag-event-list">
          <summary>{t(`更早事件（${formatNumber(earlier.length, locale)}）`, `Earlier events (${formatNumber(earlier.length, locale)})`)}</summary>
          {earlier.map((event) => retainedTimes.has(event.observedAt)
            ? <button type="button" key={event.id} onClick={() => jump(event)}>
                {timestamp(event.observedAt, locale)} · {t(event.label, event.englishLabel)}<ChevronRight size={15} aria-hidden="true" /></button>
            : <p className="diag-meta" key={event.id}>{timestamp(event.observedAt, locale)} · {t(event.label, event.englishLabel)} · {t("样本已淘汰", "Samples no longer retained")}</p>)}
        </details>}
      </section>

      <div className="diag-head diag-live-head"><h2>{t("实时指标", "Live metrics")}</h2>
        <Button className="diag-button" variant="outline" type="button" aria-label={t("刷新实时指标", "Refresh live metrics")} onClick={() => void refresh().catch(() => {})}>{t("刷新", "Refresh")}</Button>
      </div>
      <div className="diag-metrics">
        {liveCards.map(({ key, data }) => {
          const [nameZh, nameEn] = diagnosticMetrics[key].label;
          const reading = latest && diagnosticSample(latest, key);
          const latestPlotted = data.at(-1);
          const previous = latestPlotted?.observedAt === reading?.observedAt ? data.at(-2) : latestPlotted;
          const delta = reading?.value != null && previous?.value != null && comparable(previous, reading)
            ? Math.sign(reading.value - previous.value) : 0;
          return <button className="diag-metric" key={key} type="button" aria-pressed={metric === key} aria-controls="diagnostic-main"
            onClick={() => {
              setMetric(key);
              document.getElementById('diagnostic-main')?.scrollIntoView({ block: 'start' });
            }}>
            <span className="diag-metric-head">
              <span className="diag-metric-title">{t(nameZh, nameEn)}{reading?.carrier && ` · ${reading.carrier.band}`}</span>
              <span className="diag-metric-reading" data-tone={reading && sampleTone(reading)}>{readingText(reading, locale, t)}
                {delta !== 0 && <small className="diag-trend" aria-label={delta > 0 ? t("较上一读数上升", "Increased since the previous reading") : t("较上一读数下降", "Decreased since the previous reading")}>{delta > 0 ? '▲' : '▼'}</small>}
              </span>
            </span>
            <span className="diag-meta">{readingMeta(reading, key, locale, t)}</span>
            {readingNote(reading, t) && <span className="diag-meta">{readingNote(reading, t)}</span>}
            <DiagnosticPlot metric={key} series={data} range={liveRange} compact />
          </button>;
        })}
      </div>
    </div>
  );
}
