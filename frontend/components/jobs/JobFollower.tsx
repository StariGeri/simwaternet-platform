"use client";

import { useEffect, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";
import { QueryClient, useQueryClient } from "@tanstack/react-query";
import { ToastAction } from "@/components/ui/toast";
import { formatRunPeriod } from "@/components/simulation/RunList";
import { useToast } from "@/hooks/use-toast";
import { useAuthStore } from "@/stores/auth-store";
import { FollowOutcome, followJob } from "@/lib/follow-job";
import { getGenerationJob, getSimulationRun, listUnfinishedJobs } from "@/server/simulation";
import { readFromServer } from "@/lib/server-read";
import { useCitySelectionStore } from "@/stores/city-selection-store";
import { BackgroundJob, generationName, isGeneration, useJobStore } from "@/stores/job-store";
import { City, GenerationJob } from "@/types/city";
import { SimulationRun } from "@/types/simulation";

/** Where a run is opened: the simulation page, at its city and run. */
export const runAddress = (run: Pick<SimulationRun, "city_id" | "job_id">) =>
  `/simulation?city=${run.city_id}&run=${run.job_id}`;

/** Whether the run is the one the simulation page shows right now. */
const isOnScreen = (run: SimulationRun) =>
  window.location.pathname === "/simulation" &&
  new URLSearchParams(window.location.search).get("run") === run.job_id;

/**
 * Follows every job this user started (cities being generated, simulations
 * being computed) on whichever page they are, and tells them when one has
 * ended. Renders nothing: the city list, the run list and the menu show the
 * jobs from the store.
 *
 * Jobs from before the page was loaded (a reload, another tab) are picked up
 * from the server, so leaving a page loses nothing.
 */
export function JobFollower() {
  const user = useAuthStore((state) => state.user);
  // viewers start nothing
  const startsJobs = user?.role === "admin" || user?.role === "operator";
  const jobs = useJobStore((state) => state.jobs);
  const queryClient = useQueryClient();
  const router = useRouter();
  const { toast } = useToast();

  // read when a job ends, not when its follow starts
  const pathname = usePathname();
  const onCitiesPage = useRef(false);
  onCitiesPage.current = pathname === "/cities";

  // what is being followed, with the switch that stops it
  const followed = useRef(new Map<string, { stopped: boolean }>());

  useEffect(() => {
    if (!startsJobs) return;
    let stale = false;
    readFromServer(() => listUnfinishedJobs())
      .then((answer) => {
        if (stale || !answer.success) return;
        answer.data.forEach(useJobStore.getState().track);
      })
      // the jobs started from now on are still followed
      .catch(() => undefined);
    return () => {
      stale = true;
    };
  }, [startsJobs]);

  useEffect(() => {
    const generationEnded = async (job: GenerationJob, outcome: FollowOutcome<GenerationJob>) => {
      const name = generationName(job);
      if (outcome.outcome === "final" && outcome.job.status === "finished" && outcome.job.city_id !== null) {
        const cityId = outcome.job.city_id;
        await queryClient.invalidateQueries({ queryKey: ["cities"] });
        useJobStore.getState().untrack(job.job_id);
        const { citySelected, selectCity } = useCitySelectionStore.getState();
        // the map of a city being looked at is not swapped for another
        if (onCitiesPage.current && !citySelected) selectCity(cityId);
        toast({
          title: "City generated",
          description: `"${name}" is ready.`,
          action: (
            <ToastAction
              altText={`Open ${name}`}
              onClick={() => {
                useCitySelectionStore.getState().selectCity(cityId);
                if (!onCitiesPage.current) router.push("/cities");
              }}
            >
              Open
            </ToastAction>
          ),
        });
        return;
      }

      useJobStore.getState().untrack(job.job_id);
      if (outcome.outcome === "unknown" && outcome.lostContact) {
        toast({
          title: "Lost contact with the generation",
          description: `${outcome.error}. "${name}" may still be generated: it will appear in the list.`,
          variant: "destructive",
        });
        return;
      }
      toast({
        title: "Generation failed",
        description:
          outcome.outcome === "unknown"
            ? outcome.error
            : `"${name}" could not be generated. Try another seed or a smaller size.`,
        variant: "destructive",
      });
    };

    const simulationEnded = async (run: SimulationRun, outcome: FollowOutcome<SimulationRun>) => {
      useJobStore.getState().untrack(run.job_id);
      await refreshRunsOf(queryClient, run.city_id);
      const what = `${cityName(queryClient, run.city_id)}, ${formatRunPeriod(run)}`;

      if (outcome.outcome === "final" && outcome.job.status === "finished") {
        // on the page that shows it, the results simply appear
        const shown = isOnScreen(run);
        toast({
          title: "Simulation completed",
          description: `${what}: the results are ready.`,
          action: shown ? undefined : (
            <ToastAction altText={`Open ${what}`} onClick={() => router.push(runAddress(run))}>
              Open
            </ToastAction>
          ),
        });
        return;
      }
      // the page that shows it says what went wrong there, at length
      if (isOnScreen(run)) return;
      toast({
        title: outcome.outcome === "unknown" && outcome.lostContact ? "Lost contact with the simulation" : "Simulation failed",
        description:
          outcome.outcome === "unknown"
            ? `${what}: ${outcome.error}.`
            : `${what} could not be simulated.`,
        variant: "destructive",
      });
    };

    const follow = async (job: BackgroundJob, handle: { stopped: boolean }) => {
      const update = { cancelled: () => handle.stopped, onUpdate: useJobStore.getState().track };
      if (isGeneration(job)) {
        const outcome = await followJob(job, getGenerationJob, update);
        if (outcome.outcome !== "cancelled") await generationEnded(job, outcome);
      } else {
        const outcome = await followJob(job, getSimulationRun, update);
        if (outcome.outcome !== "cancelled") await simulationEnded(job, outcome);
      }
    };

    for (const job of jobs) {
      if (followed.current.has(job.job_id)) continue;
      const handle = { stopped: false };
      followed.current.set(job.job_id, handle);
      void follow(job, handle);
    }
  }, [jobs, queryClient, router, toast]);

  // Leaving the signed-in pages (signing out) stops following, and forgets
  // the jobs: the next user to sign in here must not see them.
  useEffect(() => {
    const following = followed.current;
    return () => {
      following.forEach((handle) => {
        handle.stopped = true;
      });
      following.clear();
      useJobStore.getState().clear();
    };
  }, []);

  return null;
}

/** The runs of a city are listed on the simulation page and the dashboard. */
const refreshRunsOf = (queryClient: QueryClient, cityId: number) =>
  queryClient.invalidateQueries({ queryKey: ["simulation-runs", cityId] });

const cityName = (queryClient: QueryClient, cityId: number) =>
  queryClient.getQueryData<City[]>(["cities"])?.find((city) => city.id === cityId)?.name ?? "A simulation";
