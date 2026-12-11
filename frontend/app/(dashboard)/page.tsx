"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AlertCircle, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { RunSummaryView } from "@/components/dashboard/RunSummaryView";
import { useCitiesQuery } from "@/hooks/queries/use-cities-query";
import { useRunSummaryQuery, useRunsQuery } from "@/hooks/dashboard/use-run-summary";
import { useCanGenerate, useIsSharedWithMe } from "@/hooks/use-role";
import { SharedBadge } from "@/components/generation/SharedBadge";
import { isRunning } from "@/lib/follow-job";
import { cityStyleLabel, kilometres } from "@/lib/city-options";
import { formatDateRange, formatMoment } from "@/lib/format";

/** A message in place of the figures, with what can be done about it. */
function Notice({ title, children, action }: { title: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <Card className="border-dashed">
      <CardContent className="flex flex-col items-center justify-center gap-2 py-14 text-center">
        <h2 className="text-lg font-semibold">{title}</h2>
        <p className="max-w-md text-sm text-muted-foreground">{children}</p>
        {action && <div className="mt-3">{action}</div>}
      </CardContent>
    </Card>
  );
}

function Problem({ message }: { message: string }) {
  return (
    <div role="alert" className="flex items-center gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
      <AlertCircle className="h-4 w-4 shrink-0" />
      {message}
    </div>
  );
}

function Loading() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading">
      <Skeleton className="h-9 w-72" />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-28" />
        ))}
      </div>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Skeleton className="h-80" />
        <Skeleton className="h-80" />
      </div>
    </div>
  );
}

/**
 * The results of one simulation of a city in figures. The newest finished
 * run is shown unless another one is picked.
 */
export default function Dashboard() {
  const canGenerate = useCanGenerate();
  const cities = useCitiesQuery();
  const [cityId, setCityId] = useState<number | null>(null);
  const [pickedRunId, setPickedRunId] = useState<string | null>(null);

  // Start on the first city instead of an empty page.
  useEffect(() => {
    if (cityId === null && cities.data && cities.data.length > 0) {
      setCityId(cities.data[0].id);
    }
  }, [cityId, cities.data]);

  const city = cities.data?.find((candidate) => candidate.id === cityId) ?? null;
  const sharedWithMe = useIsSharedWithMe(city);
  const runs = useRunsQuery(city ? city.id : null);
  const finished = runs.data?.filter((run) => run.status === "finished") ?? [];
  const running = runs.data?.some(isRunning) ?? false;
  const run = finished.find((candidate) => candidate.job_id === pickedRunId) ?? finished[0] ?? null;
  const summary = useRunSummaryQuery(run ? run.job_id : null);

  const body = () => {
    if (cities.isLoading) return <Loading />;
    if (cities.error) return <Problem message={cities.error.message} />;
    if (!cities.data || cities.data.length === 0) {
      return canGenerate ? (
        <Notice
          title="No cities yet"
          action={
            <Button asChild>
              <Link href="/cities">Generate a city</Link>
            </Button>
          }
        >
          Generate a city first, then run a simulation on it. Its results appear here.
        </Notice>
      ) : (
        <Notice title="No cities yet">No city has been shared with you yet. Ask its owner to share one.</Notice>
      );
    }
    if (!city || runs.isLoading) return <Loading />;
    if (runs.error) return <Problem message={runs.error.message} />;
    if (!run) {
      return running ? (
        <Notice title="A simulation is being computed">
          <Loader2 className="mr-2 inline h-4 w-4 animate-spin align-text-bottom" />
          The first simulation of {city.name} is not finished yet. Its results appear here as soon as it is.
        </Notice>
      ) : (
        <Notice
          title="No simulation yet"
          action={
            sharedWithMe ? undefined : (
              <Button asChild>
                {/* at this city, ready to run its first simulation */}
                <Link href={`/simulation?city=${city.id}`}>Go to simulations</Link>
              </Button>
            )
          }
        >
          {sharedWithMe
            ? `${city.name} has not been simulated yet. Its owner has to run a simulation first; its figures appear here then.`
            : `${city.name} has not been simulated yet. The figures on this page come from a finished simulation.`}
        </Notice>
      );
    }
    if (summary.isLoading) return <Loading />;
    if (summary.error) return <Problem message={summary.error.message} />;
    if (!summary.data) return <Loading />;
    return <RunSummaryView key={run.job_id} summary={summary.data} />;
  };

  return (
    <div className="min-h-screen bg-muted/30">
      <div className="container mx-auto space-y-6 px-6 py-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Dashboard</h1>
            <p className="mt-1 flex items-center gap-2 text-sm text-muted-foreground">
              {city
                ? `${city.name}: ${cityStyleLabel(city.template)}, ${kilometres(city.width)} × ${kilometres(city.height)}`
                : "A simulation of a city in figures"}
              {sharedWithMe && <SharedBadge />}
            </p>
          </div>

          {cities.data && cities.data.length > 0 && (
            <div className="flex flex-col gap-3 sm:flex-row">
              <div className="grid gap-1.5">
                <span id="dashboard-city" className="text-xs font-medium text-muted-foreground">
                  City
                </span>
                <Select
                  value={cityId?.toString() ?? ""}
                  onValueChange={(value) => {
                    setCityId(Number(value));
                    setPickedRunId(null);
                  }}
                >
                  <SelectTrigger className="w-56" aria-labelledby="dashboard-city">
                    <SelectValue placeholder="Select a city" />
                  </SelectTrigger>
                  <SelectContent>
                    {cities.data.map((candidate) => (
                      <SelectItem key={candidate.id} value={candidate.id.toString()}>
                        {candidate.name || `City ${candidate.id}`}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {run && (
                <div className="grid gap-1.5">
                  <span id="dashboard-run" className="text-xs font-medium text-muted-foreground">
                    Simulation
                  </span>
                  <Select value={run.job_id} onValueChange={setPickedRunId}>
                    <SelectTrigger className="w-[26rem]" aria-labelledby="dashboard-run">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {finished.map((candidate) => (
                        <SelectItem key={candidate.job_id} value={candidate.job_id}>
                          {formatDateRange(candidate.params.start_date, candidate.params.end_date)}, computed{" "}
                          {formatMoment(candidate.created_at)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
            </div>
          )}
        </div>

        {body()}
      </div>
    </div>
  );
}
