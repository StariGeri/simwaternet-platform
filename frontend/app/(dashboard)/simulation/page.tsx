"use client";

import { Suspense, useState, useEffect, useMemo } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useIsDark } from "@/hooks/use-is-dark";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { City } from "@/types/city";
import { CityNetwork, Junction, Pipe, Sink, SimulationRun } from "@/types/simulation";
import { Building } from "@/types/building";
import { useSimulationData } from "@/hooks/simulation/use-simulation-data";
import { useSimulationPlayback } from "@/hooks/simulation/use-simulation-playback";
import { CitySelector } from "@/components/simulation/CitySelector";
import { ComponentSearch } from "@/components/simulation/ComponentSearch";
import { DateRangePicker } from "@/components/simulation/DateRangePicker";
import { FloatingCard } from "@/components/simulation/FloatingCard";
import { RunList } from "@/components/simulation/RunList";
import { SimulationControls } from "@/components/simulation/SimulationControls";
import { Simulation2DView } from "@/components/simulation/SimulationView";
import { ComponentDetailsDrawer } from "@/components/simulation/ComponentDetailsDrawer";
import { RunStatusCard } from "@/components/simulation/RunStatusCard";
import { runAddress } from "@/components/jobs/JobFollower";
import { AlertCircle, ChevronLeft, ChevronRight, BarChart3 } from "lucide-react";
import { getCityById } from "@/server/cities";
import { listSimulationRuns, submitSimulation } from "@/server/simulation";
import { readFromServer } from "@/lib/server-read";
import { useCitiesQuery } from "@/hooks/queries/use-cities-query";
import { useToast } from "@/hooks/use-toast";
import { isSimulation, useJobStore } from "@/stores/job-store";
import { useAuthStore } from "@/stores/auth-store";
import { canManageCity, isSharedWith } from "@/hooks/use-role";

const RUNS_REFRESH_MS = 3000;

/** The address names what is shown: `?city=<id>` and maybe `&run=<job id>`. */
const cityAddress = (cityId: number) => `/simulation?city=${cityId}`;

export default function SimulationPage() {
  // reading the address needs a boundary for the time it is not known yet
  return (
    <Suspense fallback={null}>
      <SimulationPageContent />
    </Suspense>
  );
}

function SimulationPageContent() {
  const { user } = useAuthStore();
  const router = useRouter();
  const { toast } = useToast();
  // What is shown follows the address, so that a reload, a link from another
  // page (a run that has finished) or the back button shows the same thing.
  const searchParams = useSearchParams();
  const cityParam = Number(searchParams.get("city")) || null;
  const runParam = searchParams.get("run");
  const { data: cities } = useCitiesQuery();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const trackedJobs = useJobStore((state) => state.jobs);
  const [selectedCity, setSelectedCity] = useState<City | null>(null);
  const [buildings, setBuildings] = useState<Building[]>([]);
  const [network, setNetwork] = useState<CityNetwork | null>(null);
  const [cityError, setCityError] = useState<string | null>(null);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [collapsedCards, setCollapsedCards] = useState({
    citySelection: false,
    componentSearch: false,
    dateRange: false,
    runs: false,
    statistics: false,
  });
  const [statisticsPage, setStatisticsPage] = useState(0);
  const queryClient = useQueryClient();
  const simulation = useSimulationData();

  // Only the owner of a city and admins may run simulations on it. Everyone
  // else who can see the city (a share) can open its existing runs.
  const canRun = canManageCity(user, selectedCity);

  const runsQuery = useQuery({
    queryKey: ["simulation-runs", selectedCity?.id],
    enabled: !!selectedCity,
    queryFn: async () => {
      const result = await readFromServer(() => listSimulationRuns(selectedCity!.id));
      if (!result.success) throw new Error(result.error);
      return result.data;
    },
    staleTime: 0,
    // keep the list live while a run is waiting or being computed
    refetchInterval: (query) =>
      query.state.data?.some((run) => run.status === "queued" || run.status === "started") ? RUNS_REFRESH_MS : false,
  });

  const playback = useSimulationPlayback({
    isPlaying: simulation.isPlaying,
    currentDate: simulation.currentDate,
    currentHour: simulation.currentHour,
    availableDates: simulation.getAvailableDates(),
    onTimeChange: simulation.setCurrentTime,
    onPlayingChange: simulation.setPlaying,
  });

  // Collapse cards when simulation data is loaded
  const currentHourData = simulation.getCurrentHourData();

  // the selected component, followed from hour to hour
  const { selectedComponent, selectedComponentType, selectComponent } = simulation;
  useEffect(() => {
    if (!currentHourData || !selectedComponent || !selectedComponentType) {
      return;
    }

    let updatedComponent: Junction | Pipe | Sink | undefined;

    if (selectedComponentType === "junction") {
      updatedComponent = currentHourData.junctions.find(
        (j) => j.id === selectedComponent?.id
      );
    } else if (selectedComponentType === "pipe") {
      updatedComponent = currentHourData.pipes.find(
        (p) => p.id === selectedComponent?.id
      );
    } else if (selectedComponentType === "sink") {
      updatedComponent = currentHourData.sinks.find(
        (s) => s.id === selectedComponent?.id
      );
    }

    if (updatedComponent && updatedComponent !== selectedComponent) {
      selectComponent(updatedComponent, selectedComponentType);
    }
  }, [
    currentHourData,
    selectedComponent,
    selectedComponentType,
    selectComponent,
  ]);
  
  useEffect(() => {
    if (currentHourData) {
      // Collapse cards when simulation starts
      setCollapsedCards((prev) => ({
        ...prev,
        citySelection: true,
        dateRange: true,
        runs: true,
        statistics: true,
      }));
    } else {
      // Expand cards when simulation is reset/cleared
      setCollapsedCards((prev) => ({
        ...prev,
        citySelection: false,
        dateRange: false,
        runs: false,
        statistics: false,
      }));
    }
    // Only when data appears or disappears, not on every hour of playback.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!currentHourData]);

  const loadCity = async (city: City) => {
    setSelectedCity(city);
    setBuildings([]);
    setNetwork(null);
    setCityError(null);
    setIsDrawerOpen(false);
    // Whatever is on screen belongs to the previous city
    simulation.resetSimulation();

    // The buildings and the stored water network of the selected city
    const result = await readFromServer(() => getCityById(city.id)).catch(
      (error: Error) => ({ success: false as const, data: null, error: error.message }),
    );
    if (result.success && result.data) {
      setBuildings(result.data.buildings || []);
      setNetwork({
        junctions: result.data.junctions || [],
        pipes: result.data.pipes || [],
        sinks: result.data.sinks || [],
      });
    } else {
      setCityError(result.error || "Failed to load the city");
    }
  };

  const handleCitySelect = (city: City) => router.replace(cityAddress(city.id), { scroll: false });

  const handleOpenRun = (run: SimulationRun) => router.replace(runAddress(run), { scroll: false });

  // the city of the address
  const { openRun, resetSimulation } = simulation;
  const shownRunId = simulation.run?.job_id ?? null;
  useEffect(() => {
    if (!cityParam) {
      if (selectedCity) {
        setSelectedCity(null);
        setNetwork(null);
        resetSimulation();
      }
      return;
    }
    if (!cities || selectedCity?.id === cityParam) return;
    const city = cities.find((candidate) => candidate.id === cityParam);
    if (city) {
      void loadCity(city);
    } else {
      // not a city this user may see (any more)
      router.replace("/simulation", { scroll: false });
    }
    // loadCity changes with every render; what it is called for does not
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cityParam, cities, selectedCity, resetSimulation, router]);

  // The run of the address, once its city and the city's runs are there.
  // The run is known already: the user just started it, or it is listed. Its
  // state is asked for by openRun, which rides out a moment without contact.
  const listedRuns = runsQuery.data;
  const runsListed = runsQuery.isSuccess;
  useEffect(() => {
    if (!network || !selectedCity || selectedCity.id !== cityParam) return;
    if (!runParam) {
      if (shownRunId) resetSimulation();
      return;
    }
    if (shownRunId === runParam) return;

    const started = trackedJobs.find((job) => job.job_id === runParam);
    const run = started && isSimulation(started) ? started : listedRuns?.find((candidate) => candidate.job_id === runParam);
    if (run && run.city_id === selectedCity.id) {
      setIsDrawerOpen(false);
      openRun(run, network);
    } else if (runsListed) {
      // not a run of this city, or not one any more
      toast({ title: "The run could not be opened", description: "It is not among the runs of this city.", variant: "destructive" });
      router.replace(cityAddress(selectedCity.id), { scroll: false });
    }
  }, [runParam, cityParam, network, selectedCity, shownRunId, trackedJobs, listedRuns, runsListed, openRun, resetSimulation, router, toast]);

  const handleStartSimulation = async (
    startDate: string,
    endDate: string,
    ageUpperBound?: number,
    randomAnomalies?: number,
  ) => {
    if (!selectedCity || !network) return;

    setIsSubmitting(true);
    const submitted = await submitSimulation(selectedCity.id, { startDate, endDate, ageUpperBound, randomAnomalies });
    setIsSubmitting(false);
    if (!submitted.success) {
      toast({ title: "Simulation failed", description: submitted.error, variant: "destructive" });
      return;
    }
    // followed on every page from now on, and shown here while it runs
    useJobStore.getState().track(submitted.data);
    // Listed at once, newest first. The list is not asked for again here: a
    // server action still waiting for another when the address changes below
    // is dropped by Next.js (see server-read.ts). The list refreshes itself
    // while it holds a run that is not finished.
    queryClient.setQueryData<SimulationRun[]>(["simulation-runs", selectedCity.id], (listed) => [
      submitted.data,
      ...(listed ?? []).filter((run) => run.job_id !== submitted.data.job_id),
    ]);
    router.replace(runAddress(submitted.data), { scroll: false });
  };

  // The newest state of each run: the one on screen and the ones the user
  // started are asked for more often than the list is.
  const runs = useMemo(
    () =>
      runsQuery.data?.map((run) => {
        if (simulation.run?.job_id === run.job_id) return simulation.run;
        const tracked = trackedJobs.find((job) => job.job_id === run.job_id);
        return tracked && isSimulation(tracked) ? tracked : run;
      }),
    [runsQuery.data, simulation.run, trackedJobs],
  );

  // A run that finishes or fails changes its row in the list
  const followedStatus = simulation.run?.status;
  useEffect(() => {
    if (followedStatus === "finished" || followedStatus === "failed") {
      queryClient.invalidateQueries({ queryKey: ["simulation-runs"] });
    }
  }, [followedStatus, queryClient]);

  const handleComponentClick = (
    component: Junction | Pipe | Sink | null,
    type: "junction" | "pipe" | "sink" | null
  ) => {
    if (component && type) {
      simulation.selectComponent(component, type);
      setIsDrawerOpen(true);
    } else {
      // Deselect when clicking empty space
      setIsDrawerOpen(false);
      simulation.selectComponent(null, null);
    }
  };

  const handleDrawerClose = () => {
    setIsDrawerOpen(false);
    simulation.selectComponent(null, null);
  };

  const handleJunctionClick = (junctionId: string) => {
    const currentHourData = simulation.getCurrentHourData();
    if (currentHourData) {
      const junction = currentHourData.junctions.find(
        (j) => j.id === junctionId
      );
      if (junction) {
        simulation.selectComponent(junction, "junction");
        // Keep drawer open to show the new junction
      }
    }
  };

  const handlePipeClick = (pipeId: string) => {
    const currentHourData = simulation.getCurrentHourData();
    if (currentHourData) {
      const pipe = currentHourData.pipes.find((p) => p.id === pipeId);
      if (pipe) {
        simulation.selectComponent(pipe, "pipe");
        // Keep drawer open to show the new pipe
      }
    }
  };

  const handleSinkClick = (sinkId: string) => {
    const currentHourData = simulation.getCurrentHourData();
    if (currentHourData) {
      const sink = currentHourData.sinks.find((s) => s.id === sinkId);
      if (sink) {
        simulation.selectComponent(sink, "sink");
        // Keep drawer open to show the new sink
      }
    }
  };

  const toggleCard = (cardName: keyof typeof collapsedCards) => {
    setCollapsedCards((prev) => ({
      ...prev,
      [cardName]: !prev[cardName],
    }));
  };

  // Theme-aware styles
  const isDark = useIsDark();
  const bgClass = isDark ? "bg-black" : "bg-gray-100";
  const glassyBg = isDark ? "bg-black/20" : "bg-white/90";
  const glassyBorder = isDark ? "border-white/10" : "border-gray-200";
  const textPrimary = isDark ? "text-white" : "text-gray-900";
  const textSecondary = isDark ? "text-white/70" : "text-gray-600";
  const hoverBg = isDark ? "hover:bg-black/30" : "hover:bg-white";
  const emptyMessage = !selectedCity
    ? "Select a city to see its water network"
    : simulation.isLoading
      ? ""
      : canRun
        ? "Pick a period and start a simulation, or open an earlier run"
        : "Open a simulation run to see the network";

  const statisticsViews = useMemo(() => {
    if (!currentHourData) {
      return [] as {
        title: string;
        subtitle: string;
        labels: string[];
        values: number[];
      }[];
    }

    const speedValues = currentHourData.pipes
      .map((p) => p.v_mean_m_per_s ?? 0)
      .filter((value) => Number.isFinite(value) && value >= 0);

    const ageValues = [
      ...currentHourData.junctions.map((j) => j.age ?? 0),
      ...currentHourData.pipes.map((p) => p.age ?? 0),
      ...currentHourData.sinks.map((s) => s.age ?? 0),
    ].filter((value) => Number.isFinite(value) && value >= 0);

    const wearValues = [
      ...currentHourData.junctions.map((j) => j.wear ?? 0),
      ...currentHourData.pipes.map((p) => p.wear ?? 0),
      ...currentHourData.sinks.map((s) => s.wear ?? 0),
    ].filter((value) => Number.isFinite(value) && value >= 0);

    const wearDeltaValues = [
      ...currentHourData.junctions.map((j) => (j.wear ?? 0) - (j.age_wear_threshold ?? 0)),
      ...currentHourData.pipes.map((p) => (p.wear ?? 0) - (p.age_wear_threshold ?? 0)),
      ...currentHourData.sinks.map((s) => (s.wear ?? 0) - (s.age_wear_threshold ?? 0)),
    ].filter((value) => Number.isFinite(value));

    const pressureValues = [
      ...currentHourData.junctions.map((j) => j.pn_bar ?? 0),
      ...currentHourData.pipes.map((p) => p.p_from_bar ?? 0),
      ...currentHourData.pipes.map((p) => p.p_to_bar ?? 0),
    ].filter((value) => Number.isFinite(value) && value >= 0);

    const countByBins = (
      values: number[],
      bins: Array<{ label: string; min: number; max: number }>
    ) =>
      bins.map((bin, index) => {
        const isLast = index === bins.length - 1;
        return values.filter((value) => {
          if (isLast) {
            return value >= bin.min && value <= bin.max;
          }
          return value >= bin.min && value < bin.max;
        }).length;
      });

    const speedBins = [
      { label: "0-0.2", min: 0, max: 0.2 },
      { label: "0.2-0.5", min: 0.2, max: 0.5 },
      { label: "0.5-1.0", min: 0.5, max: 1.0 },
      { label: "1.0-1.5", min: 1.0, max: 1.5 },
      { label: "1.5+", min: 1.5, max: Number.MAX_SAFE_INTEGER },
    ];

    const ageBins = [
      { label: "0-5", min: 0, max: 5 },
      { label: "5-10", min: 5, max: 10 },
      { label: "10-20", min: 10, max: 20 },
      { label: "20-30", min: 20, max: 30 },
      { label: "30-50", min: 30, max: 50 },
      { label: "50+", min: 50, max: Number.MAX_SAFE_INTEGER },
    ];

    const wearBins = [
      { label: "0-20", min: 0, max: 20 },
      { label: "20-40", min: 20, max: 40 },
      { label: "40-60", min: 40, max: 60 },
      { label: "60-80", min: 60, max: 80 },
      { label: "80-100", min: 80, max: 100 },
    ];

    const pressureBins = [
      { label: "0-1", min: 0, max: 1 },
      { label: "1-2", min: 1, max: 2 },
      { label: "2-3", min: 2, max: 3 },
      { label: "3-4", min: 3, max: 4 },
      { label: "4+", min: 4, max: Number.MAX_SAFE_INTEGER },
    ];

    const wearDeltaBins = [
      { label: "<0", min: -Number.MAX_SAFE_INTEGER, max: 0 },
      { label: "0-5", min: 0, max: 5 },
      { label: "5-15", min: 5, max: 15 },
      { label: "15+", min: 15, max: Number.MAX_SAFE_INTEGER },
    ];

    const countByBinsExtended = (
      values: number[],
      bins: Array<{ label: string; min: number; max: number }>
    ) =>
      bins.map((bin, index) => {
        const isFirst = index === 0;
        const isLast = index === bins.length - 1;
        return values.filter((value) => {
          if (isFirst) {
            return value < bin.max;
          }
          if (isLast) {
            return value >= bin.min;
          }
          return value >= bin.min && value < bin.max;
        }).length;
      });

    return [
      {
        title: "Flow velocity",
        subtitle: "Pipes (m/s)",
        labels: speedBins.map((bin) => bin.label),
        values: countByBins(speedValues, speedBins),
      },
      {
        title: "Age",
        subtitle: "All components (years)",
        labels: ageBins.map((bin) => bin.label),
        values: countByBins(ageValues, ageBins),
      },
      {
        title: "Wear",
        subtitle: "All components (%)",
        labels: wearBins.map((bin) => bin.label),
        values: countByBins(wearValues, wearBins),
      },
      {
        title: "Pressure",
        subtitle: "Junctions and pipes (bar)",
        labels: pressureBins.map((bin) => bin.label),
        values: countByBins(pressureValues, pressureBins),
      },
      {
        title: "Wear above the age baseline",
        subtitle: "Current wear minus what age alone explains (%)",
        labels: wearDeltaBins.map((bin) => bin.label),
        values: countByBinsExtended(wearDeltaValues, wearDeltaBins),
      },
    ];
  }, [currentHourData]);

  const activeStatistics = statisticsViews[statisticsPage];
  const maxStatValue = activeStatistics
    ? Math.max(...activeStatistics.values, 1)
    : 1;

  return (
      <div className={`relative h-screen ${bgClass} overflow-hidden`}>

        {/* Full Content Area 2D View */}
        <div className="absolute inset-0">
          <Simulation2DView
            data={currentHourData}
            emptyMessage={emptyMessage}
            buildings={buildings}
            onComponentClick={handleComponentClick}
            selectedComponent={simulation.selectedComponent}
            selectedComponentType={simulation.selectedComponentType}
          />
        </div>

        {/* Floating Glassy Controls */}
        {/* Top Center - Component Search */}
        {currentHourData && (
          <div className="absolute top-4 left-1/2 -translate-x-1/2">
            <FloatingCard
              title="Component Search"
              accent="amber"
              collapsed={collapsedCards.componentSearch}
              onToggle={() => toggleCard("componentSearch")}
            >
              <ComponentSearch
                currentHourData={currentHourData}
                onComponentSelect={handleComponentClick}
              />
            </FloatingCard>
          </div>
        )}

        {/* Top Left - City, new simulation, existing runs (offset for sidebar trigger) */}
        {/* The column scrolls when it is taller than the window. Only the cards take
            pointer events, so the map stays draggable around them. */}
        <div className="pointer-events-none absolute bottom-0 left-14 top-2 space-y-4 overflow-y-auto p-2 [&>*]:pointer-events-auto">
          <FloatingCard
            title="City Selection"
            accent="blue"
            collapsed={collapsedCards.citySelection}
            onToggle={() => toggleCard("citySelection")}
          >
            <CitySelector
              selectedCityId={selectedCity?.id}
              onCitySelect={handleCitySelect}
            />
            {cityError && (
              <p className={`mt-2 text-sm ${isDark ? "text-red-400" : "text-red-600"}`}>{cityError}</p>
            )}
            {/* why there is no way to start a run: the city is someone else's */}
            {selectedCity && isSharedWith(user, selectedCity) && (
              <p className={`mt-2 text-xs ${isDark ? "text-gray-400" : "text-gray-500"}`}>
                Shared with you: you can open its runs. Only its owner starts new ones.
              </p>
            )}
          </FloatingCard>

          {/* How far the run on screen has got */}
          {simulation.isLoading && (
            <RunStatusCard
              run={simulation.run}
              followedEverywhere={trackedJobs.some((job) => job.job_id === simulation.run?.job_id)}
            />
          )}

          {/* Error Display */}
          {simulation.error && (
            <div
              role="alert"
              className={`w-80 ${
                isDark
                  ? "bg-red-900/30 border-red-500/30"
                  : "bg-red-50 border-red-200"
              } backdrop-blur-md border rounded-xl p-4`}
            >
              <div
                className={`flex items-center gap-3 ${
                  isDark ? "text-red-400" : "text-red-600"
                } mb-2`}
              >
                <AlertCircle className="h-5 w-5" />
                <div className="font-semibold">Simulation Error</div>
              </div>
              <p
                className={`text-sm ${
                  isDark ? "text-red-300" : "text-red-700"
                }`}
              >
                {simulation.error}
              </p>
            </div>
          )}
          {/* New simulation: owner and admins only */}
          {selectedCity && canRun && (
            <FloatingCard
              title="Simulation Period"
              accent="green"
              collapsed={collapsedCards.dateRange}
              onToggle={() => toggleCard("dateRange")}
            >
              <DateRangePicker
                onStartSimulation={handleStartSimulation}
                disabled={isSubmitting || !network}
              />
            </FloatingCard>
          )}

          {/* Runs that already exist for this city */}
          {selectedCity && (
            <FloatingCard
              title="Simulation Runs"
              accent="cyan"
              collapsed={collapsedCards.runs}
              onToggle={() => toggleCard("runs")}
            >
              <RunList
                runs={runs}
                isLoading={runsQuery.isPending}
                error={runsQuery.error ? runsQuery.error.message : null}
                activeRunId={simulation.run?.job_id ?? null}
                canRun={canRun}
                disabled={!network}
                onOpen={handleOpenRun}
              />
            </FloatingCard>
          )}

          {/* Network Statistics */}
          {currentHourData && (
            <FloatingCard
              title="Network Statistics"
              accent="purple"
              collapsed={collapsedCards.statistics}
              onToggle={() => toggleCard("statistics")}
            >
            {activeStatistics ? (
              <>
                <div className={`mb-3 flex items-center justify-between ${textSecondary}`}>
                  <div className="flex items-center gap-2 text-xs">
                    <BarChart3 className="h-3.5 w-3.5" />
                    <span className="font-medium">{activeStatistics.title}</span>
                  </div>
                  <div className="text-[11px]">{activeStatistics.subtitle}</div>
                </div>

                <div className="h-36 grid gap-2 items-end" style={{ gridTemplateColumns: `repeat(${activeStatistics.labels.length}, minmax(0, 1fr))` }}>
                  {activeStatistics.values.map((value, index) => (
                    <div key={activeStatistics.labels[index]} className="flex flex-col items-center gap-1">
                      <span className={`${textSecondary} text-[10px]`}>{value}</span>
                      <div className={`w-full rounded-t ${isDark ? "bg-purple-400/80" : "bg-purple-500/80"}`} style={{ height: `${Math.max((value / maxStatValue) * 88, 6)}px` }}></div>
                      <span className={`${textSecondary} text-[10px] leading-tight text-center`}>{activeStatistics.labels[index]}</span>
                    </div>
                  ))}
                </div>

                <div className="mt-3 flex items-center justify-between">
                  <button
                    type="button"
                    className={`p-1.5 rounded border ${glassyBorder} ${hoverBg} ${textPrimary}`}
                    onClick={() => setStatisticsPage((prev) => (prev - 1 + statisticsViews.length) % statisticsViews.length)}
                    aria-label="Previous chart"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>

                  <div className="flex items-center gap-1.5">
                    {statisticsViews.map((_, index) => (
                      <button
                        key={index}
                        type="button"
                        onClick={() => setStatisticsPage(index)}
                        className={`h-2 w-2 rounded-full ${index === statisticsPage ? "bg-purple-500" : isDark ? "bg-white/30" : "bg-gray-400"}`}
                        aria-label={`Statistics page ${index + 1}`}
                      />
                    ))}
                  </div>

                  <button
                    type="button"
                    className={`p-1.5 rounded border ${glassyBorder} ${hoverBg} ${textPrimary}`}
                    onClick={() => setStatisticsPage((prev) => (prev + 1) % statisticsViews.length)}
                    aria-label="Next chart"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              </>
            ) : (
              <div className={`text-sm ${textSecondary}`}>No data available</div>
            )}
            </FloatingCard>
          )}

        </div>

        {/* Bottom Center - Simulation Controls */}
        {simulation.data && (
          <div className="absolute bottom-4 left-1/2 transform -translate-x-1/2">
            <div
              className={`${glassyBg} backdrop-blur-md border ${glassyBorder} rounded-xl p-4 ${
                isDark ? "shadow-lg" : "shadow-md"
              }`}
            >
              <SimulationControls
                isPlaying={simulation.isPlaying}
                currentDate={simulation.currentDate}
                currentHour={simulation.currentHour}
                availableDates={simulation.getAvailableDates()}
                onTimeChange={simulation.setCurrentTime}
                onPlayingChange={simulation.setPlaying}
                onStepForward={playback.stepForward}
                onStepBackward={playback.stepBackward}
                onJumpToStart={playback.jumpToStart}
                onJumpToEnd={playback.jumpToEnd}
                canStepForward={playback.canStepForward}
                canStepBackward={playback.canStepBackward}
                disabled={simulation.isLoading}
              />
            </div>
          </div>
        )}

        {/* Component Details Drawer */}
        <ComponentDetailsDrawer
          isOpen={isDrawerOpen}
          onClose={handleDrawerClose}
          component={simulation.selectedComponent}
          componentType={simulation.selectedComponentType}
          simulationData={currentHourData ?? undefined}
          buildings={buildings}
          onJunctionClick={handleJunctionClick}
          onPipeClick={handlePipeClick}
          onSinkClick={handleSinkClick}
        />
      </div>
  );
}
