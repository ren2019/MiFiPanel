import { useLocale } from '../locale';
import { formatClock, formatNumber } from '../format';
import { chartDomain, chartPosition, comparable, references, type ChartRange } from './diagnosticChart';
import { diagnosticMetrics, diagnosticsCadence, type DiagnosticEvent, type DiagnosticMetric, type DiagnosticSample } from './history';

const markerSpacing = 0.12;
const shortPlotHeight = 116;

interface EventTrack {
  events: DiagnosticEvent[];
  selectedId?: string;
  onSelect: (event: DiagnosticEvent) => void;
}

function groupNearbyEvents(events: DiagnosticEvent[], range: ChartRange) {
  const groups: { first: DiagnosticEvent; events: DiagnosticEvent[] }[] = [];
  const spacing = (range.to - range.from) * markerSpacing;
  for (const event of events) {
    const last = groups.at(-1);
    if (last && event.observedAt - last.first.observedAt < spacing) last.events.push(event);
    else groups.push({ first: event, events: [event] });
  }
  return groups;
}

export function DiagnosticPlot({ metric, series, range, cursor, eventTrack, compact = false, showAxis = true }: {
  metric: DiagnosticMetric;
  series: DiagnosticSample[];
  range: ChartRange;
  cursor?: number;
  eventTrack?: EventTrack;
  compact?: boolean;
  showAxis?: boolean;
}) {
  const { locale, t } = useLocale();
  const tickClock = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' });
  const { min, max } = chartDomain(metric, series);
  const width = 400;
  const height = compact ? 42 : 148;
  const x = (at: number) => 2 + (width - 4) * chartPosition(at, range);
  const y = (value: number) => 2 + (height - 4) * ((max - value) / (max - min));
  const left = (at: number) => x(at) / width * 100;
  const top = (value: number) => `${y(value) / height * 100}%`;
  const reference = references[metric];
  const limits = reference?.limits ?? [];
  const bounds = [min, ...limits, max];
  const lines: string[][] = [];
  let previous: DiagnosticSample | undefined;
  for (const sample of series) {
    if (sample.quality !== 'valid' || sample.value == null) {
      previous = undefined;
      continue;
    }
    const point = `${x(sample.observedAt).toFixed(2)},${y(sample.value).toFixed(2)}`;
    if (previous && comparable(previous, sample) && sample.observedAt - previous.observedAt <= diagnosticsCadence * 2) {
      lines.at(-1)?.push(point);
    } else {
      lines.push([point]);
    }
    previous = sample;
  }
  const cursorSample = cursor == null ? undefined : series.find((sample) => sample.observedAt === cursor);
  const eventGroups = eventTrack ? groupNearbyEvents(eventTrack.events, range) : [];
  const eventTimes = new Set(eventTrack?.events.map((event) => event.observedAt));
  const unit = diagnosticMetrics[metric].unit;
  const staggerThresholds = limits.some((value, index) => index > 0 && (y(limits[index - 1]) - y(value)) / height * shortPlotHeight < 13);

  return (
    <div className={compact ? 'diag-plot diag-mini' : 'diag-plot'}>
      {eventGroups.length > 0 && <div className="diag-marker-rail" aria-hidden="true">
        {eventGroups.map(({ first, events }, index) => {
          const start = left(first.observedAt);
          const end = left(events.at(-1)?.observedAt ?? first.observedAt);
          const selected = events.some((event) => event.id === eventTrack?.selectedId);
          return (
            <div key={first.id} className="diag-marker-group">
              {end > start && <span className="diag-marker-span" style={{ left: `${start}%`, width: `${end - start}%` }} />}
              <span className="diag-marker" style={{ left: `clamp(10px, ${(start + end) / 2}%, calc(100% - 10px))` }}
                data-selected={selected}>{formatNumber(index + 1, locale)}</span>
            </div>
          );
        })}
      </div>}
      <div className="diag-plot-surface">
        <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-hidden="true">
          {reference?.tones.map((tone, index) => (
            <rect key={index} className="diag-zone" data-tone={tone} x={0} width={width}
              y={index === bounds.length - 2 ? 0 : y(bounds[index + 1])}
              height={(index === 0 ? height : y(bounds[index])) - (index === bounds.length - 2 ? 0 : y(bounds[index + 1]))} />
          ))}
          {(compact ? [] : Array.from({ length: 5 }, (_, tick) => tick)).map((tick) => (
            <line key={tick} className="diag-grid" x1={0} x2={width} y1={tick * height / 4} y2={tick * height / 4} />
          ))}
          {limits.filter((value) => !compact || (metric === 'battery-power' && value === 0)).map((value) =>
            <line key={value} className={metric === 'battery-power' && value === 0 ? 'diag-zero' : 'diag-threshold'}
              x1={0} x2={width} y1={y(value)} y2={y(value)} />)}
          {[...eventTimes].map((at) => (
            <line key={at} className="diag-event-line" x1={x(at)} x2={x(at)} y1={0} y2={height} />
          ))}
          {lines.map((line) => (
            <polyline className="diag-series" key={line[0]} points={[...line, ...(line.length === 1 ? [line[0]] : [])].join(' ')} />
          ))}
          {cursor != null && <line className="diag-cursor-line" x1={x(cursor)} x2={x(cursor)} y1={0} y2={height} />}
        </svg>
        {!compact && showAxis && limits.map((value, index) => (
          <span key={value} className="diag-threshold-label"
            style={{ top: `clamp(7px, ${top(value)}, calc(100% - 7px))`, insetInlineStart: 4 + (staggerThresholds ? index * 50 : 0) }}>
            {formatNumber(value, locale)}{unit === '%' ? '' : ' '}{unit}
          </span>
        ))}
        {cursorSample?.quality === 'valid' && cursorSample.value != null && (
          <span className="diag-cursor-dot" style={{ left: `${left(cursorSample.observedAt)}%`, top: top(cursorSample.value) }} aria-hidden="true" />
        )}
      </div>
      {!compact && showAxis && <div className="diag-axis" aria-label={t("时间刻度", "Time scale")}>{Array.from({ length: 4 }, (_, index) => {
        const at = range.from + (range.to - range.from) * index / 3;
        return <time key={at} dateTime={new Date(at).toISOString()}>{tickClock.format(at)}</time>;
      })}</div>}
      {eventTrack && eventGroups.length > 0 && <ol className="diag-event-labels" aria-label={t("时间轴事件", "Timeline events")}>
        {eventGroups.flatMap(({ events }, index) => events.map((event) => (
          <li key={event.id}>
            <button className="diag-event" type="button" data-level={event.level}
              aria-pressed={event.id === eventTrack.selectedId} onClick={() => eventTrack.onSelect(event)}>
              <span className="diag-event-index">{formatNumber(index + 1, locale)}</span>
              <time dateTime={new Date(event.observedAt).toISOString()}>{formatClock(event.observedAt, locale)}</time>
              <strong>{t(event.label, event.englishLabel)}</strong>
            </button>
          </li>
        )))}
      </ol>}
    </div>
  );
}
