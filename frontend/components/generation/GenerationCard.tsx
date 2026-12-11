"use client";

import { Clock, Loader2 } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { useNow } from "@/hooks/use-now";
import { cityStyleLabel, kilometres } from "@/lib/city-options";
import { formatElapsed } from "@/lib/format";
import { cn } from "@/lib/utils";
import { generationName } from "@/stores/job-store";
import { GenerationJob } from "@/types/city";

/** What a generation is doing, as the run list says it of a simulation. */
const STATE = {
  queued: {
    label: "Queued",
    detail: "Waiting for a free worker",
    icon: Clock,
    className: "text-amber-600 dark:text-amber-300",
    spin: false,
  },
  started: {
    label: "Generating",
    detail: "Laying out streets, buildings and pipes",
    icon: Loader2,
    className: "text-blue-600 dark:text-blue-300",
    spin: true,
  },
};

/**
 * A city that is being generated, where it will be in the list. It cannot be
 * opened yet; it turns into the city when the generation has finished.
 */
export function GenerationCard({ job }: { job: GenerationJob }) {
  const now = useNow();
  const state = job.status === "started" ? STATE.started : STATE.queued;
  const Icon = state.icon;
  const { template, width, height, seed } = job.params;
  const name = generationName(job);

  return (
    <Card className="overflow-hidden border-dashed border-border bg-muted/30">
      <CardContent className="p-3">
        <div className="flex flex-col gap-1">
          <div className="flex min-h-7 items-center justify-between gap-2">
            <span className="truncate font-medium text-muted-foreground">{name}</span>
            <span role="status" className={cn("flex shrink-0 items-center gap-1 text-xs font-medium", state.className)}>
              <Icon className={cn("h-3.5 w-3.5", state.spin && "animate-spin")} aria-hidden="true" />
              {state.label}
            </span>
          </div>
          <div className="mt-1 grid gap-y-1 text-xs text-muted-foreground">
            {width !== undefined && height !== undefined && (
              <div>
                {cityStyleLabel(template)}, {kilometres(width)} × {kilometres(height)},{" "}
                {seed === null || seed === undefined ? "random seed" : `seed ${seed}`}
              </div>
            )}
            <div className="flex items-center justify-between gap-2">
              <span className="truncate">{state.detail}</span>
              <span className="shrink-0 tabular-nums" title="Time since it was asked for">
                {formatElapsed(now - new Date(job.created_at).getTime())}
              </span>
            </div>
          </div>
        </div>
      </CardContent>
      {/* moving while it runs, so that it plainly is running; nothing while it waits */}
      <div className="h-0.5 overflow-hidden">
        {job.status === "started" && (
          <div className={cn("h-full w-1/3 bg-current animate-generation motion-reduce:animate-none", state.className)} />
        )}
      </div>
    </Card>
  );
}
