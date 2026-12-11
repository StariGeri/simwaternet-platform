import { AlertTriangle, CheckCircle2, XCircle } from 'lucide-react';
import { Condition } from '@/types/simulation';
import { formatNumber } from '@/lib/format';

interface ConditionBarProps {
  /** "Junctions", "Pipes", "Sinks" */
  title: string;
  condition: Condition;
  bands: { warning_above: number; critical_above: number };
}

/**
 * How worn one kind of component is at the end of a run: one bar split into
 * healthy, warning and critical. A status colour never stands alone, so every
 * part is named with an icon and its count below the bar.
 */
export function ConditionBar({ title, condition, bands }: ConditionBarProps) {
  const parts = [
    {
      key: 'healthy',
      label: `Healthy, up to ${bands.warning_above}%`,
      count: condition.healthy,
      color: 'var(--viz-good)',
      ink: '#ffffff',
      icon: CheckCircle2,
    },
    {
      key: 'warning',
      label: `Warning, above ${bands.warning_above}%`,
      count: condition.warning,
      color: 'var(--viz-warning)',
      ink: '#0b0b0b',
      icon: AlertTriangle,
    },
    {
      key: 'critical',
      label: `Critical, above ${bands.critical_above}%`,
      count: condition.critical,
      color: 'var(--viz-critical)',
      ink: '#ffffff',
      icon: XCircle,
    },
  ];
  const share = (count: number) => (condition.total > 0 ? (count / condition.total) * 100 : 0);

  return (
    <div className="space-y-3">
      <div className="flex items-baseline justify-between gap-4">
        <h3 className="text-sm font-medium">{title}</h3>
        <p className="text-xs text-muted-foreground">
          {condition.total === 0
            ? 'None in this city'
            : `${formatNumber(condition.total)} in total, mean wear ${formatNumber(condition.mean_wear ?? 0, 1)}%, highest ${formatNumber(condition.max_wear ?? 0, 1)}%`}
        </p>
      </div>

      {condition.total > 0 && (
        <>
          <div
            className="flex h-7 gap-0.5"
            role="img"
            aria-label={`${title}: ${parts.map((part) => `${part.count} ${part.key}`).join(', ')}`}
          >
            {parts
              .filter((part) => part.count > 0)
              .map((part) => (
                <div
                  key={part.key}
                  className="flex min-w-[4px] items-center rounded px-2 text-xs font-medium tabular-nums"
                  style={{ width: `${share(part.count)}%`, background: part.color, color: part.ink }}
                  title={`${part.label}: ${formatNumber(part.count)} (${formatNumber(share(part.count), 1)}%)`}
                >
                  {/* a share is printed only where the block is wide enough to hold it */}
                  {share(part.count) >= 12 && `${formatNumber(share(part.count), 0)}%`}
                </div>
              ))}
          </div>
          <dl className="grid grid-cols-1 gap-x-6 gap-y-1 text-sm sm:grid-cols-3">
            {parts.map((part) => (
              <div key={part.key} className="flex items-center gap-2">
                <part.icon className="h-4 w-4 shrink-0" style={{ color: part.color }} aria-hidden="true" />
                <dt className="text-muted-foreground">{part.label}</dt>
                <dd className="ml-auto font-medium tabular-nums">{formatNumber(part.count)}</dd>
              </div>
            ))}
          </dl>
        </>
      )}
    </div>
  );
}
