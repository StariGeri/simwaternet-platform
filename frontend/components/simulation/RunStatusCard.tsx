'use client';

import { Clock, Loader2 } from 'lucide-react';
import { ProgressBar } from '@/components/jobs/ProgressBar';
import { useIsDark } from '@/hooks/use-is-dark';
import { useNow } from '@/hooks/use-now';
import { formatElapsed } from '@/lib/format';
import { formatFraction, formatRemaining, formatRunMoment, runProgress } from '@/lib/run-progress';
import { SimulationRun } from '@/types/simulation';
import { formatRunPeriod } from './RunList';

interface RunStatusCardProps {
  /** The run on screen; null while it is being asked for. */
  run: SimulationRun | null;
  /** Whether the user started it, and is therefore told when it is ready. */
  followedEverywhere: boolean;
}

/**
 * How far the run on screen has got, while it is waited for: in the queue,
 * computing hour by hour, storing its results, or its results being loaded.
 * Its own component, so that its clock renders only itself every second.
 */
export function RunStatusCard({ run, followedEverywhere }: RunStatusCardProps) {
  const isDark = useIsDark();
  const now = useNow();
  const unfinished = run !== null && (run.status === 'queued' || run.status === 'started');
  const progress = run && unfinished ? runProgress(run, now) : null;

  const title = !run
    ? 'Submitting simulation'
    : progress?.phase === 'queued'
      ? 'Waiting in the queue'
      : progress?.phase === 'running'
        ? 'Running simulation'
        : progress?.phase === 'saving'
          ? 'Saving the results'
          : 'Loading results';

  const detail =
    progress?.phase === 'queued'
      ? 'Waiting for a free worker'
      : progress?.phase === 'running'
        ? `${formatRunMoment(progress)} · ${formatFraction(progress.fraction)}`
        : progress?.phase === 'saving'
          ? 'Every hour is computed'
          : null;

  const accent = isDark ? 'text-blue-400' : 'text-blue-600';
  const muted = isDark ? 'text-white/70' : 'text-gray-600';
  const Icon = progress?.phase === 'queued' ? Clock : Loader2;

  return (
    <div
      role="status"
      className={`w-80 rounded-xl border p-4 backdrop-blur-md ${
        isDark ? 'border-white/10 bg-black/20 shadow-lg' : 'border-gray-200 bg-white/90 shadow-md'
      }`}
    >
      <div className={`flex items-center gap-3 ${isDark ? 'text-white' : 'text-gray-900'}`}>
        <Icon className={`h-5 w-5 shrink-0 ${accent} ${Icon === Loader2 ? 'animate-spin' : ''}`} aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <div className="font-semibold">{title}</div>
          <div className={`truncate text-sm ${muted}`}>{run ? formatRunPeriod(run) : 'Please wait...'}</div>
        </div>
        {run && unfinished && (
          <span className={`shrink-0 self-start text-sm tabular-nums ${muted}`} title="Time since it was started">
            {formatElapsed(now - new Date(run.created_at).getTime())}
          </span>
        )}
      </div>

      <ProgressBar
        value={progress?.phase === 'running' ? progress.fraction : progress?.phase === 'queued' ? 0 : null}
        label={run ? `Progress of the simulation of ${formatRunPeriod(run)}` : 'Progress of the simulation'}
        className={`mt-3 ${accent}`}
        trackClassName={isDark ? 'bg-white/10' : 'bg-gray-200'}
      />

      {detail && (
        <div className={`mt-2 flex items-center justify-between gap-2 text-xs ${muted}`}>
          <span className="truncate">{detail}</span>
          {progress?.phase === 'running' && progress.remainingMs !== null && (
            <span className="shrink-0">{formatRemaining(progress.remainingMs)}</span>
          )}
        </div>
      )}
      {unfinished && followedEverywhere && (
        <p className={`mt-2 text-xs ${muted}`}>
          You can open other runs or leave this page meanwhile; you will be told when it is ready.
        </p>
      )}
    </div>
  );
}
