import { CircleAlert, CircleCheck, TriangleAlert } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { WarningPlacement, assessWarnings } from '../health';

type Warnings = ReturnType<typeof assessWarnings>;

export function useWarningRecoveries(warnings: Warnings) {
  const [history, setHistory] = useState<Record<string, 'active' | 'recovered'>>({});
  useEffect(() => {
    setHistory((prev) => {
      const next = { ...prev };
      let changed = false;
      for (const { id, state } of warnings) {
        const latest = state === 'active' ? 'active' : state === 'normal' && prev[id] === 'active' ? 'recovered' : prev[id];
        if (latest && latest !== prev[id]) {
          next[id] = latest;
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [warnings]);
  return history;
}

export function TelemetryWarnings({ warnings, recoveries, placement }: {
  warnings: Warnings;
  recoveries: ReturnType<typeof useWarningRecoveries>;
  placement: WarningPlacement;
}) {
  return warnings.filter((warning) => warning.placement === placement).map((warning) => {
    if (warning.state === 'active') {
      const critical = warning.level === 'error';
      const Icon = critical ? CircleAlert : TriangleAlert;
      return <p key={warning.id} className={`hint-box inline ${critical ? 'error' : 'telemetry-warning'}`} role="status">
        <Icon size={16} aria-hidden="true" />{warning.message}
      </p>;
    }
    if (warning.state === 'normal' && recoveries[warning.id] === 'recovered') {
      return <p key={warning.id} className="hint-box inline telemetry-recovery" role="status">
        <CircleCheck size={16} aria-hidden="true" />{warning.recovery}
      </p>;
    }
    return null;
  });
}
