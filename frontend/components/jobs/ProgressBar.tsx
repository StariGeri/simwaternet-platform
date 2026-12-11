import { cn } from "@/lib/utils";

interface ProgressBarProps {
  /** Done, from 0 to 1. Without it the bar sweeps: something runs, how far is not known. */
  value?: number | null;
  /** What is in progress, for screen readers. */
  label: string;
  /** The colour of the bar, as a text colour class. */
  className?: string;
  /** The track behind the bar. */
  trackClassName?: string;
}

/** A thin bar of the progress of a job that runs in the background. */
export function ProgressBar({ value, label, className, trackClassName }: ProgressBarProps) {
  const known = value !== null && value !== undefined;
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={known ? Math.floor(value * 100) : undefined}
      className={cn("h-1 w-full overflow-hidden rounded-full", trackClassName ?? "bg-muted", className)}
    >
      <div
        className={cn(
          "h-full rounded-full bg-current",
          known ? "transition-[width] duration-700 ease-out" : "w-1/3 animate-generation motion-reduce:animate-none",
        )}
        style={known ? { width: `${Math.max(2, value * 100)}%` } : undefined}
      />
    </div>
  );
}
