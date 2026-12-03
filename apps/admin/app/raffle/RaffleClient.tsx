"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ArrowPathIcon,
  ArrowsPointingInIcon,
  ArrowsPointingOutIcon,
  CheckIcon,
  ClipboardDocumentIcon,
  SparklesIcon,
  SpeakerWaveIcon,
  SpeakerXMarkIcon,
  TrashIcon,
  TrophyIcon,
  UserGroupIcon,
} from "@heroicons/react/16/solid";
import { useEventContext } from "@/app/EventContext";
import {
  Alert,
  Button,
  Card,
  CountPill,
  EmptyState,
  Input,
  Label,
  PageHeader,
  StatusPill,
  Toggle,
  Well,
} from "@/app/components/ui";
import {
  buildSlotReel,
  getEligibleEntries,
  pickRandomEntry,
  type SlotReel,
} from "./raffle-selection";
import { RaffleSlotMachine } from "./RaffleSlotMachine";
import { RaffleStage, type RaffleStageHandle } from "./RaffleStage";
import { RaffleSoundEngine } from "./sound";
import type {
  RaffleEntry,
  RafflePhase,
  RaffleResponse,
  RaffleWinner,
  TicketTypeKey,
} from "./types";

const ALL_TICKET_TYPES: readonly TicketTypeKey[] = [
  "STANDARD",
  "VIP",
  "EXTERNAL",
  "STANDBY",
];

const TICKET_TYPE_LABELS: Record<TicketTypeKey, string> = {
  STANDARD: "Standard",
  VIP: "VIP",
  EXTERNAL: "External",
  STANDBY: "Standby",
};

const POLL_INTERVAL_MS = 10_000;

function winnersStorageKey(eventId: string): string {
  return `ssb-raffle-winners:${eventId}`;
}

function loadStoredWinners(eventId: string): RaffleWinner[] {
  if (typeof window === "undefined" || !eventId) return [];
  try {
    const raw = window.sessionStorage.getItem(winnersStorageKey(eventId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as RaffleWinner[]) : [];
  } catch {
    return [];
  }
}

function saveStoredWinners(eventId: string, winners: RaffleWinner[]): void {
  if (typeof window === "undefined" || !eventId) return;
  try {
    if (winners.length === 0) {
      window.sessionStorage.removeItem(winnersStorageKey(eventId));
    } else {
      window.sessionStorage.setItem(
        winnersStorageKey(eventId),
        JSON.stringify(winners),
      );
    }
  } catch {
    // Ignore storage quota / privacy-mode errors
  }
}

function clearStoredWinners(eventId: string): void {
  if (typeof window === "undefined" || !eventId) return;
  try {
    window.sessionStorage.removeItem(winnersStorageKey(eventId));
  } catch {
    // Ignore storage quota / privacy-mode errors
  }
}

function formatDrawnTime(iso: string): string {
  return new Date(iso).toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
    timeZone: "America/Los_Angeles",
  });
}

type ActiveSlotDraw = {
  id: number;
  reel: SlotReel;
  winner: RaffleEntry;
  round: number;
  prize: string | null;
  poolCount: number;
};

export default function RaffleClient() {
  const { events, selectedEventId } = useEventContext();
  const currentEvent = events.find((e) => e.id === selectedEventId);

  if (!selectedEventId) {
    return (
      <div className="px-4 py-8 sm:px-6 space-y-6">
        <PageHeader
          title="Raffle"
          subtitle="Select an event from the sidebar to run a live raffle among checked-in attendees."
        />
        <EmptyState
          title="No event selected"
          hint="Pick an event in the sidebar event switcher to launch the raffle stage."
        />
      </div>
    );
  }

  return (
    <RaffleEventArena
      key={selectedEventId}
      eventId={selectedEventId}
      fallbackEventName={currentEvent?.name ?? null}
    />
  );
}

function RaffleEventArena({
  eventId,
  fallbackEventName,
}: {
  eventId: string;
  fallbackEventName: string | null;
}) {
  const [data, setData] = useState<RaffleResponse | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  // Raffle state
  const [phase, setPhase] = useState<RafflePhase>("idle");
  const [winners, setWinners] = useState<RaffleWinner[]>(() =>
    loadStoredWinners(eventId),
  );
  const [activeWinner, setActiveWinner] = useState<RaffleWinner | null>(null);
  const [activeDraw, setActiveDraw] = useState<ActiveSlotDraw | null>(null);
  const [hypeProgress, setHypeProgress] = useState<number>(0);

  // Settings
  const [prizeLabel, setPrizeLabel] = useState("");
  const [allowedTypes, setAllowedTypes] = useState<Set<TicketTypeKey>>(
    () => new Set(ALL_TICKET_TYPES),
  );
  const [excludePastWinners, setExcludePastWinners] = useState(true);
  const [liveSyncEnabled, setLiveSyncEnabled] = useState(true);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [stageMode, setStageMode] = useState(false);
  const [copiedWinners, setCopiedWinners] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);

  // Live arrival tracking
  const [newArrivals, setNewArrivals] = useState<RaffleEntry[]>([]);
  const [arrivalBanner, setArrivalBanner] = useState<string | null>(null);
  const knownEntryIdsRef = useRef<Set<string>>(new Set());
  const hasLoadedInitialRef = useRef(false);

  // Refs for timers, stage handle, and audio synth
  const stageRef = useRef<RaffleStageHandle | null>(null);
  const stageWrapperRef = useRef<HTMLDivElement | null>(null);
  const soundRef = useRef<RaffleSoundEngine | null>(null);
  const drawTimeoutsRef = useRef<number[]>([]);
  const bannerTimeoutRef = useRef<number | null>(null);
  const drawCounterRef = useRef<number>(0);

  // Detect prefers-reduced-motion
  useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReducedMotion(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  // Init audio engine
  useEffect(() => {
    const engine = new RaffleSoundEngine();
    soundRef.current = engine;
    return () => {
      engine.dispose();
      soundRef.current = null;
    };
  }, []);

  useEffect(() => {
    soundRef.current?.setEnabled(soundEnabled);
  }, [soundEnabled]);

  const clearDrawTimeouts = useCallback(() => {
    for (const id of drawTimeoutsRef.current) {
      window.clearTimeout(id);
    }
    drawTimeoutsRef.current = [];
  }, []);

  useEffect(() => {
    return () => {
      clearDrawTimeouts();
      if (bannerTimeoutRef.current !== null) {
        window.clearTimeout(bannerTimeoutRef.current);
      }
    };
  }, [clearDrawTimeouts]);

  // Persist winners per event
  useEffect(() => {
    saveStoredWinners(eventId, winners);
  }, [eventId, winners]);

  // Fetch checked-in entries for the selected event
  const fetchRaffleData = useCallback(
    async (
      targetEventId: string,
      opts?: { initial?: boolean; signal?: AbortSignal },
    ) => {
      try {
        if (!opts?.initial) {
          setIsRefreshing(true);
          setError(null);
        }

        const res = await fetch(`/api/events/${targetEventId}/raffle`, {
          signal: opts?.signal,
        });
        if (!res.ok) {
          const errJson = await res.json().catch(() => ({}));
          throw new Error(
            (errJson as { error?: string }).error ||
              "Failed to load checked-in attendees",
          );
        }

        const json: RaffleResponse = await res.json();
        if (opts?.signal?.aborted) return;

        // Detect newly checked-in attendees after the initial load
        if (hasLoadedInitialRef.current) {
          const freshlyCheckedIn = json.entries.filter(
            (entry) => !knownEntryIdsRef.current.has(entry.id),
          );
          if (freshlyCheckedIn.length > 0) {
            setNewArrivals((prev) => [...prev, ...freshlyCheckedIn]);
            const label =
              freshlyCheckedIn.length === 1
                ? `${freshlyCheckedIn[0]!.name} just checked in!`
                : `+${freshlyCheckedIn.length} attendees just checked in!`;
            setArrivalBanner(label);
            if (bannerTimeoutRef.current !== null) {
              window.clearTimeout(bannerTimeoutRef.current);
            }
            bannerTimeoutRef.current = window.setTimeout(() => {
              setArrivalBanner(null);
            }, 4200);
          }
        }

        knownEntryIdsRef.current = new Set(json.entries.map((e) => e.id));
        hasLoadedInitialRef.current = true;
        setData(json);
      } catch (err: unknown) {
        if (
          opts?.signal?.aborted ||
          (err as { name?: string } | null)?.name === "AbortError"
        ) {
          return;
        }
        console.error("Failed to fetch raffle data:", err);
        setError(
          err instanceof Error ? err.message : "Failed to load raffle data",
        );
      } finally {
        if (!opts?.signal?.aborted) {
          setIsLoading(false);
          setIsRefreshing(false);
        }
      }
    },
    [],
  );

  // Initial load on mount
  useEffect(() => {
    const controller = new AbortController();
    void fetchRaffleData(eventId, { initial: true, signal: controller.signal });
    return () => controller.abort();
  }, [eventId, fetchRaffleData]);

  // Live check-in polling
  useEffect(() => {
    if (!liveSyncEnabled) return;
    const intervalId = window.setInterval(() => {
      if (phase === "idle") {
        void fetchRaffleData(eventId, { initial: false });
      }
    }, POLL_INTERVAL_MS);
    return () => window.clearInterval(intervalId);
  }, [eventId, liveSyncEnabled, phase, fetchRaffleData]);

  // Compute counts by ticket type & eligible pool
  const allEntries = useMemo(() => data?.entries ?? [], [data]);

  const countsByType = useMemo(() => {
    const counts: Record<TicketTypeKey, number> = {
      STANDARD: 0,
      VIP: 0,
      EXTERNAL: 0,
      STANDBY: 0,
    };
    for (const entry of allEntries) {
      counts[entry.type]++;
    }
    return counts;
  }, [allEntries]);

  const excludedIds = useMemo(() => {
    if (!excludePastWinners) return new Set<string>();
    return new Set(winners.map((w) => w.entry.id));
  }, [excludePastWinners, winners]);

  const eligibleEntries = useMemo(
    () => getEligibleEntries(allEntries, excludedIds, allowedTypes),
    [allEntries, excludedIds, allowedTypes],
  );

  // Launch the slot-machine raffle draw
  const handleRunRaffle = useCallback(() => {
    if (phase === "hype") return;

    const pool = getEligibleEntries(allEntries, excludedIds, allowedTypes);

    if (pool.length === 0) {
      setError(
        "No eligible checked-in attendees left to draw from. Reset winners or adjust ticket filters.",
      );
      return;
    }

    const chosenWinner = pickRandomEntry(pool);
    if (!chosenWinner) return;

    clearDrawTimeouts();
    setError(null);
    setActiveWinner(null);
    setHypeProgress(0);

    const reel = buildSlotReel(pool, chosenWinner, {
      spinRows: reducedMotion ? 16 : 78,
    });

    drawCounterRef.current += 1;
    setActiveDraw({
      id: drawCounterRef.current,
      reel,
      winner: chosenWinner,
      round: winners.length + 1,
      prize: prizeLabel.trim() || null,
      poolCount: pool.length,
    });
    setPhase("hype");
    soundRef.current?.playVortexStart();
  }, [
    phase,
    allEntries,
    excludedIds,
    allowedTypes,
    clearDrawTimeouts,
    reducedMotion,
    winners.length,
    prizeLabel,
  ]);

  const handleSlotTick = useCallback((entry: RaffleEntry, progress: number) => {
    setHypeProgress(progress);
    stageRef.current?.highlightEntry(entry.id);
    soundRef.current?.playTick(progress);
  }, []);

  const handleSlotLockIn = useCallback((winner: RaffleEntry) => {
    setHypeProgress(1);
    stageRef.current?.highlightEntry(winner.id);
    soundRef.current?.playLockIn();
  }, []);

  const handleSlotComplete = useCallback(() => {
    if (!activeDraw) return;
    const winnerRecord: RaffleWinner = {
      id: `${activeDraw.winner.id}-${Date.now()}`,
      entry: activeDraw.winner,
      drawnAt: new Date().toISOString(),
      round: activeDraw.round,
      prize: activeDraw.prize,
      status: "won",
    };

    setActiveDraw(null);
    setActiveWinner(winnerRecord);
    setWinners((prev) => [winnerRecord, ...prev]);
    setPhase("reveal");
    soundRef.current?.playFanfare();

    // Secondary celebratory confetti wave
    const secondWaveId = window.setTimeout(() => {
      stageRef.current?.launchConfetti(1);
    }, 900);
    drawTimeoutsRef.current.push(secondWaveId);
  }, [activeDraw]);

  const handleBackToStage = useCallback(() => {
    clearDrawTimeouts();
    setActiveDraw(null);
    setActiveWinner(null);
    setHypeProgress(0);
    setPhase("idle");
  }, [clearDrawTimeouts]);

  const handleToggleType = (type: TicketTypeKey) => {
    setAllowedTypes((prev) => {
      const next = new Set(prev);
      if (next.has(type)) {
        if (next.size === 1) return prev; // Keep at least one ticket type selected
        next.delete(type);
      } else {
        next.add(type);
      }
      return next;
    });
  };

  const handleToggleStageMode = useCallback(() => {
    const next = !stageMode;
    setStageMode(next);
    if (typeof document !== "undefined") {
      if (next && stageWrapperRef.current?.requestFullscreen) {
        void stageWrapperRef.current.requestFullscreen().catch(() => {});
      } else if (!next && document.fullscreenElement) {
        void document.exitFullscreen().catch(() => {});
      }
    }
  }, [stageMode]);

  // Sync Stage Mode if user presses Escape to exit native fullscreen
  useEffect(() => {
    const onFsChange = () => {
      if (!document.fullscreenElement) {
        setStageMode(false);
      }
    };
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  // Keyboard shortcuts for live event stage operation
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);
      if (isTyping) return;

      if (e.code === "Space" && phase === "idle" && eligibleEntries.length > 0) {
        e.preventDefault();
        handleRunRaffle();
      } else if (e.key === "s" || e.key === "S") {
        if (phase === "idle") {
          stageRef.current?.shake();
          soundRef.current?.playPop(2);
        }
      } else if (e.key === "f" || e.key === "F") {
        e.preventDefault();
        handleToggleStageMode();
      } else if (e.key === "m" || e.key === "M") {
        setSoundEnabled((prev) => !prev);
      } else if (e.key === "Escape") {
        if (phase === "reveal") {
          handleBackToStage();
        } else if (stageMode) {
          setStageMode(false);
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    phase,
    eligibleEntries.length,
    stageMode,
    handleRunRaffle,
    handleToggleStageMode,
    handleBackToStage,
  ]);

  const handleCopyWinners = async () => {
    if (winners.length === 0) return;
    const text = [...winners]
      .reverse()
      .map((w) => {
        const prizePart = w.prize ? ` — ${w.prize}` : "";
        const statusPart = w.status === "skipped" ? " [Skipped]" : "";
        return `Round #${w.round}${prizePart}: ${w.entry.name} (${w.entry.email})${statusPart}`;
      })
      .join("\n");
    try {
      await navigator.clipboard.writeText(text);
      setCopiedWinners(true);
      window.setTimeout(() => setCopiedWinners(false), 2000);
    } catch {
      // Clipboard may be restricted in non-HTTPS contexts
    }
  };

  const handleToggleWinnerStatus = (winnerId: string) => {
    setWinners((prev) =>
      prev.map((w) =>
        w.id === winnerId
          ? { ...w, status: w.status === "won" ? "skipped" : "won" }
          : w,
      ),
    );
  };

  const handleRemoveWinner = (winnerId: string) => {
    setWinners((prev) => prev.filter((w) => w.id !== winnerId));
  };

  const handleHardReset = useCallback(() => {
    clearDrawTimeouts();
    clearStoredWinners(eventId);
    setWinners([]);
    setActiveWinner(null);
    setActiveDraw(null);
    setHypeProgress(0);
    setError(null);
    setPhase("idle");
    stageRef.current?.clearPile(true);
  }, [clearDrawTimeouts, eventId]);

  const handleConsumeArrivals = useCallback(() => {
    setNewArrivals([]);
  }, []);

  const eventTitle = data?.event.name || fallbackEventName || "Event";
  const scannedCount = data?.scannedCount ?? 0;
  const totalTickets = data?.totalTickets ?? 0;
  const confirmedWinnersCount = winners.filter((w) => w.status === "won").length;
  const pulledWinnersChronological = useMemo(
    () => [...winners].reverse(),
    [winners],
  );

  return (
    <div className="px-4 py-8 sm:px-6 space-y-6">
      {/* Header */}
      <PageHeader
        title={`Raffle · ${eventTitle}`}
        subtitle="Live physics stage streaming checked-in attendees. Hit Run Raffle to spin the slot drum and draw a fair random winner."
      >
        {data?.event.live && (
          <StatusPill color="emerald" dot>
            Live event
          </StatusPill>
        )}
        <Button
          variant="secondary"
          onClick={() => setSoundEnabled((v) => !v)}
          title={
            soundEnabled ? "Mute sound effects (M)" : "Enable sound effects (M)"
          }
          aria-label={
            soundEnabled ? "Mute sound effects" : "Enable sound effects"
          }
          className="inline-flex items-center gap-1.5"
        >
          {soundEnabled ? (
            <SpeakerWaveIcon
              className="size-4 shrink-0 text-emerald-400"
              aria-hidden="true"
            />
          ) : (
            <SpeakerXMarkIcon
              className="size-4 shrink-0 text-zinc-400"
              aria-hidden="true"
            />
          )}
          <span className="hidden sm:inline">
            {soundEnabled ? "Sound on" : "Muted"}
          </span>
        </Button>
        <Button
          variant="secondary"
          disabled={isRefreshing || phase === "hype"}
          onClick={() => void fetchRaffleData(eventId, { initial: false })}
          className="inline-flex items-center gap-1.5"
        >
          <ArrowPathIcon
            className={`size-4 shrink-0 ${isRefreshing ? "animate-spin" : ""}`}
            aria-hidden="true"
          />
          <span className="hidden sm:inline">Sync</span>
        </Button>
        {winners.length > 0 && (
          <Button
            variant="secondary"
            danger
            disabled={phase === "hype"}
            onClick={handleHardReset}
            title="Hard reset raffle back to Round #1 and clear pulled winners"
            className="inline-flex items-center gap-1.5"
          >
            <TrashIcon className="size-4 shrink-0" aria-hidden="true" />
            <span>Reset raffle</span>
          </Button>
        )}
        <Button
          variant="secondary"
          onClick={handleToggleStageMode}
          title="Projector fullscreen stage mode (F)"
          className="inline-flex items-center gap-1.5"
        >
          <ArrowsPointingOutIcon
            className="size-4 shrink-0"
            aria-hidden="true"
          />
          <span>Stage mode</span>
        </Button>
      </PageHeader>

      {error && (
        <Alert tone="error" onDismiss={() => setError(null)}>
          {error}
        </Alert>
      )}

      {/* Main Interactive Physics Arena */}
      <div
        ref={stageWrapperRef}
        className={
          stageMode
            ? "fixed inset-0 z-[200] flex h-dvh w-screen flex-col bg-zinc-950"
            : "relative overflow-hidden rounded-2xl border border-white/10 bg-zinc-950 shadow-2xl"
        }
      >
        <div
          className={
            stageMode
              ? "relative flex-1 w-full h-full"
              : "relative h-[64vh] min-h-[560px] max-h-[860px] w-full"
          }
        >
          {/* Physics Canvas */}
          <RaffleStage
            ref={stageRef}
            entries={eligibleEntries}
            newArrivals={newArrivals}
            phase={phase}
            hypeProgress={hypeProgress}
            stageMode={stageMode}
            reducedMotion={reducedMotion}
            onConsumeArrivals={handleConsumeArrivals}
          />

          {/* Top Floating HUD & Pulled Winners Strip */}
          <div className="pointer-events-none absolute inset-x-0 top-0 z-20 flex flex-col gap-2.5 p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="pointer-events-auto flex flex-wrap items-center gap-2">
                {stageMode && (
                  <div className="rounded-full bg-zinc-900/85 px-3.5 py-1.5 text-sm font-serif font-semibold text-white ring-1 ring-inset ring-white/15 backdrop-blur-md">
                    {eventTitle}
                  </div>
                )}
                <div className="inline-flex items-center gap-2 rounded-full bg-zinc-900/85 px-3 py-1.5 text-xs font-medium text-zinc-200 ring-1 ring-inset ring-white/10 backdrop-blur-md">
                  <span
                    aria-hidden="true"
                    className={`size-2 rounded-full ${
                      liveSyncEnabled
                        ? "bg-emerald-400 animate-pulse"
                        : "bg-zinc-500"
                    }`}
                  />
                  <span className="tabular-nums font-semibold text-white">
                    {scannedCount.toLocaleString()}
                  </span>
                  <span className="text-zinc-400">
                    checked in
                    {totalTickets > 0 && (
                      <span className="hidden sm:inline">
                        {" "}
                        / {totalTickets.toLocaleString()}
                      </span>
                    )}
                  </span>
                </div>

                <div className="inline-flex items-center gap-1.5 rounded-full bg-zinc-900/85 px-3 py-1.5 text-xs font-medium text-zinc-200 ring-1 ring-inset ring-white/10 backdrop-blur-md">
                  <UserGroupIcon
                    className="size-3.5 text-rose-400"
                    aria-hidden="true"
                  />
                  <span className="tabular-nums font-semibold text-white">
                    {eligibleEntries.length.toLocaleString()}
                  </span>
                  <span className="text-zinc-400">eligible</span>
                </div>

                {prizeLabel.trim() && (
                  <div className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/15 px-3 py-1.5 text-xs font-medium text-amber-200 ring-1 ring-inset ring-amber-400/30 backdrop-blur-md">
                    <TrophyIcon
                      className="size-3.5 text-amber-400"
                      aria-hidden="true"
                    />
                    <span>{prizeLabel.trim()}</span>
                  </div>
                )}
              </div>

              {/* Playful Physics Controls & Stage Mode Exit */}
              <div className="pointer-events-auto flex items-center gap-2">
                {phase === "idle" && eligibleEntries.length > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        stageRef.current?.dropBurst(10);
                        soundRef.current?.playPop(0);
                      }}
                      className="rounded-lg bg-zinc-900/85 px-2.5 py-1.5 text-xs font-medium text-zinc-200 ring-1 ring-inset ring-white/10 backdrop-blur-md hover:bg-white/10 hover:text-white transition-colors"
                      title="Drop a burst of names from the sky"
                    >
                      Rain burst
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        stageRef.current?.shake();
                        soundRef.current?.playPop(3);
                      }}
                      className="rounded-lg bg-zinc-900/85 px-2.5 py-1.5 text-xs font-medium text-zinc-200 ring-1 ring-inset ring-white/10 backdrop-blur-md hover:bg-white/10 hover:text-white transition-colors"
                      title="Toss the pile into the air (S)"
                    >
                      Shake pile
                    </button>
                    <button
                      type="button"
                      onClick={() => stageRef.current?.clearPile()}
                      className="hidden sm:inline-flex rounded-lg bg-zinc-900/85 px-2.5 py-1.5 text-xs font-medium text-zinc-400 ring-1 ring-inset ring-white/10 backdrop-blur-md hover:bg-white/10 hover:text-white transition-colors"
                      title="Clear current pile and let names refill"
                    >
                      Clear
                    </button>
                  </>
                )}

                {stageMode && (
                  <>
                    {winners.length > 0 && phase !== "hype" && (
                      <button
                        type="button"
                        onClick={handleHardReset}
                        title="Hard reset raffle back to Round #1 and clear pulled winners"
                        className="inline-flex items-center gap-1.5 rounded-lg bg-rose-950/80 px-2.5 py-1.5 text-xs font-medium text-rose-200 ring-1 ring-inset ring-rose-500/35 backdrop-blur-md hover:bg-rose-900/80 hover:text-white transition-colors"
                      >
                        <TrashIcon className="size-3.5" aria-hidden="true" />
                        Reset
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setSoundEnabled((v) => !v)}
                      aria-label={soundEnabled ? "Mute sound" : "Unmute sound"}
                      className="rounded-lg bg-zinc-900/85 p-2 text-zinc-200 ring-1 ring-inset ring-white/10 backdrop-blur-md hover:bg-white/10"
                    >
                      {soundEnabled ? (
                        <SpeakerWaveIcon
                          className="size-4 text-emerald-400"
                          aria-hidden="true"
                        />
                      ) : (
                        <SpeakerXMarkIcon
                          className="size-4 text-zinc-400"
                          aria-hidden="true"
                        />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={handleToggleStageMode}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-900/85 px-3 py-1.5 text-xs font-medium text-zinc-200 ring-1 ring-inset ring-white/10 backdrop-blur-md hover:bg-white/10"
                    >
                      <ArrowsPointingInIcon
                        className="size-4"
                        aria-hidden="true"
                      />
                      Exit stage
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Pulled Winners Strip (visible on stage in both normal & Stage Mode) */}
            {pulledWinnersChronological.length > 0 && phase !== "hype" && (
              <div
                aria-label="Pulled raffle winners"
                className="pointer-events-auto flex max-h-24 flex-wrap items-center gap-1.5 overflow-y-auto scrollbar-thin rounded-2xl bg-zinc-900/80 px-3 py-2 ring-1 ring-inset ring-white/10 backdrop-blur-md"
              >
                <span className="inline-flex items-center gap-1.5 pr-1 text-xs font-semibold text-amber-300">
                  <TrophyIcon className="size-3.5 shrink-0" aria-hidden="true" />
                  <span>Pulled ({pulledWinnersChronological.length})</span>
                </span>
                {pulledWinnersChronological.map((w) => {
                  const isCurrent =
                    phase === "reveal" && activeWinner?.id === w.id;
                  return (
                    <span
                      key={w.id}
                      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${
                        isCurrent
                          ? "bg-amber-500/25 text-amber-100 ring-amber-400/50"
                          : w.status === "skipped"
                            ? "bg-white/5 text-zinc-400 line-through ring-white/10"
                            : "bg-white/[0.07] text-zinc-100 ring-white/15"
                      }`}
                    >
                      <span className="tabular-nums text-[11px] text-zinc-400">
                        #{w.round}
                      </span>
                      <span>{w.entry.name}</span>
                    </span>
                  );
                })}
              </div>
            )}
          </div>

          {/* Live Check-in Arrival Toast */}
          {arrivalBanner && phase === "idle" && (
            <div className="pointer-events-none absolute bottom-20 left-1/2 z-30 -translate-x-1/2">
              <div className="animate-raffle-slot inline-flex items-center gap-2 rounded-full bg-emerald-500/20 px-4 py-1.5 text-xs font-semibold text-emerald-200 ring-1 ring-inset ring-emerald-400/40 backdrop-blur-md shadow-lg">
                <SparklesIcon
                  className="size-3.5 text-emerald-300"
                  aria-hidden="true"
                />
                {arrivalBanner}
              </div>
            </div>
          )}

          {/* Loading / Empty Stage Overlays */}
          {isLoading && (
            <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-zinc-950/70 backdrop-blur-xs">
              <div className="size-8 animate-spin rounded-full border-2 border-white/15 border-t-rose-500" />
              <p className="mt-3 text-sm text-zinc-400">
                Loading checked-in attendees…
              </p>
            </div>
          )}

          {!isLoading && allEntries.length === 0 && (
            <div className="absolute inset-0 z-20 flex flex-col items-center justify-center px-6 text-center">
              <div className="max-w-sm rounded-2xl border border-dashed border-white/15 bg-zinc-900/80 px-6 py-8 backdrop-blur-md">
                <p className="font-serif text-lg font-semibold text-white">
                  Waiting for check-ins
                </p>
                <p className="mt-2 text-sm text-zinc-400">
                  No attendees have checked in for this event yet. As soon as
                  tickets are scanned at the door, names will start falling from
                  the sky!
                </p>
                <div className="mt-4">
                  <Button
                    variant="secondary"
                    onClick={() =>
                      void fetchRaffleData(eventId, { initial: false })
                    }
                  >
                    Check again
                  </Button>
                </div>
              </div>
            </div>
          )}

          {!isLoading &&
            allEntries.length > 0 &&
            eligibleEntries.length === 0 &&
            phase === "idle" && (
              <div className="absolute inset-0 z-20 flex flex-col items-center justify-center px-6 text-center">
                <div className="max-w-sm rounded-2xl border border-white/10 bg-zinc-900/90 px-6 py-8 backdrop-blur-md shadow-2xl">
                  <p className="font-serif text-lg font-semibold text-white">
                    Everyone has been drawn!
                  </p>
                  <p className="mt-2 text-sm text-zinc-400">
                    All matching checked-in attendees have already won or been
                    filtered out.
                  </p>
                  <div className="mt-5 flex flex-wrap justify-center gap-2">
                    <Button variant="primary" onClick={handleHardReset}>
                      Reset winners pool
                    </Button>
                    <Button
                      variant="secondary"
                      onClick={() => setExcludePastWinners(false)}
                    >
                      Allow repeat winners
                    </Button>
                  </div>
                </div>
              </div>
            )}

          {/* ACT 2: FULL-STAGE SLOT MACHINE REEL OVERLAY */}
          {phase === "hype" && activeDraw && (
            <RaffleSlotMachine
              key={activeDraw.id}
              reel={activeDraw.reel}
              stageMode={stageMode}
              reducedMotion={reducedMotion}
              prizeLabel={activeDraw.prize}
              poolCount={activeDraw.poolCount}
              onTick={handleSlotTick}
              onLockIn={handleSlotLockIn}
              onComplete={handleSlotComplete}
            />
          )}

          {/* ACT 3: WINNER CELEBRATION OVERLAY */}
          {phase === "reveal" && activeWinner && (
            <div
              role="dialog"
              aria-label="Raffle winner"
              className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center px-4 pt-28 pb-10 sm:px-8"
            >
              <div
                className={`pointer-events-auto animate-raffle-winner relative flex w-full flex-col items-center justify-center overflow-hidden rounded-3xl border border-amber-400/35 bg-zinc-950/92 text-center shadow-[0_0_120px_rgba(244,63,94,0.36)] backdrop-blur-xl ${
                  stageMode
                    ? "min-h-[56vh] max-w-5xl px-10 py-14 sm:px-16 sm:py-16"
                    : "min-h-[54%] max-w-3xl px-8 py-10 sm:px-12 sm:py-12"
                }`}
              >
                {/* Ambient golden-rose top glow */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute -top-28 left-1/2 h-56 w-[32rem] -translate-x-1/2 rounded-full bg-linear-to-r from-rose-500/30 via-amber-400/35 to-rose-500/30 blur-3xl"
                />

                <div className="relative flex flex-col items-center">
                  <div className="inline-flex items-center gap-2 rounded-full bg-amber-500/15 px-4 py-1.5 text-xs sm:text-sm font-semibold text-amber-300 ring-1 ring-inset ring-amber-400/35">
                    <TrophyIcon
                      className="size-4 text-amber-400"
                      aria-hidden="true"
                    />
                    <span>
                      {activeWinner.prize
                        ? `${activeWinner.prize} · Winner`
                        : `Raffle Winner · Round #${activeWinner.round}`}
                    </span>
                  </div>

                  <h2
                    className={`mt-6 font-serif font-semibold tracking-tight text-balance text-white ${
                      stageMode
                        ? "text-6xl sm:text-8xl lg:text-9xl"
                        : "text-4xl sm:text-6xl lg:text-7xl"
                    }`}
                  >
                    {activeWinner.entry.name}
                  </h2>

                  <div className="mt-10 flex flex-wrap items-center justify-center gap-3">
                    <Button
                      variant="primary"
                      onClick={() => handleRunRaffle()}
                      disabled={eligibleEntries.length === 0}
                      className={`inline-flex items-center gap-2 ${
                        stageMode ? "px-7 py-3.5 text-base" : "px-5 py-2.5 text-sm"
                      }`}
                    >
                      <SparklesIcon
                        className="size-4 shrink-0"
                        aria-hidden="true"
                      />
                      Draw next winner
                    </Button>
                    <Button
                      variant="secondary"
                      onClick={handleBackToStage}
                      className={
                        stageMode ? "px-6 py-3.5 text-base" : "px-4 py-2.5 text-sm"
                      }
                    >
                      Back to pile
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Bottom Floating Run Raffle Action Bar (Idle State) */}
          {phase === "idle" && eligibleEntries.length > 0 && !isLoading && (
            <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex justify-center bg-linear-to-t from-zinc-950/90 via-zinc-950/40 to-transparent px-4 pt-12 pb-5">
              <div className="pointer-events-auto flex items-center gap-3">
                <Button
                  variant="primary"
                  onClick={() => handleRunRaffle()}
                  className="inline-flex items-center gap-2.5 rounded-xl bg-rose-600 px-7 py-3 text-base font-semibold text-white shadow-[0_0_36px_rgba(244,63,94,0.45)] hover:bg-rose-500 transition-all active:scale-[0.98]"
                >
                  <SparklesIcon
                    className="size-5 shrink-0"
                    aria-hidden="true"
                  />
                  <span>Run Raffle</span>
                </Button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Controls & Winners History Panels */}
      {!stageMode && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Left: Raffle Settings & Filters */}
          <Card className="lg:col-span-5 space-y-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-white">
                Raffle settings
              </h2>
              <span className="text-xs text-zinc-400 tabular-nums">
                {eligibleEntries.length.toLocaleString()} of{" "}
                {allEntries.length.toLocaleString()} eligible
              </span>
            </div>

            {/* Optional Prize Label */}
            <div className="space-y-1.5">
              <Label htmlFor="raffle-prize-label">
                Prize label (optional)
              </Label>
              <Input
                id="raffle-prize-label"
                name="prizeLabel"
                type="text"
                maxLength={80}
                value={prizeLabel}
                onChange={(e) => setPrizeLabel(e.target.value)}
                placeholder="e.g. Signed book, Merch bundle, Front-row seats"
              />
            </div>

            {/* Eligible Ticket Types */}
            <div className="space-y-2">
              <Label>Eligible ticket types</Label>
              <div className="flex flex-wrap gap-2">
                {ALL_TICKET_TYPES.map((type) => {
                  const active = allowedTypes.has(type);
                  const count = countsByType[type];
                  return (
                    <button
                      key={type}
                      type="button"
                      onClick={() => handleToggleType(type)}
                      aria-pressed={active}
                      className={`inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-medium ring-1 ring-inset transition-colors ${
                        active
                          ? "bg-rose-500/15 text-white ring-rose-500/40"
                          : "bg-white/5 text-zinc-400 ring-white/10 hover:bg-white/10 hover:text-zinc-200"
                      }`}
                    >
                      <span>{TICKET_TYPE_LABELS[type]}</span>
                      <CountPill active={active}>{count}</CountPill>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Toggles */}
            <Well className="space-y-3.5">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-medium text-zinc-200">
                    Exclude previous winners
                  </p>
                  <p className="text-xs text-zinc-400">
                    Prevent someone from winning twice in this session
                  </p>
                </div>
                <Toggle
                  checked={excludePastWinners}
                  onChange={setExcludePastWinners}
                  aria-label="Exclude previous winners"
                />
              </div>

              <div className="border-t border-white/10 pt-3.5 flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-medium text-zinc-200">
                    Live check-in stream
                  </p>
                  <p className="text-xs text-zinc-400">
                    Auto-sync every 10s so newly scanned attendees drop in live
                  </p>
                </div>
                <Toggle
                  checked={liveSyncEnabled}
                  onChange={setLiveSyncEnabled}
                  aria-label="Live check-in stream"
                />
              </div>
            </Well>
          </Card>

          {/* Right: Winners History */}
          <Card className="lg:col-span-7 flex flex-col">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-white/10">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold text-white">
                  Winners history
                </h2>
                <CountPill active={confirmedWinnersCount > 0}>
                  {confirmedWinnersCount}
                </CountPill>
              </div>
              {winners.length > 0 && (
                <div className="flex items-center gap-2">
                  <Button
                    variant="ghost"
                    onClick={() => void handleCopyWinners()}
                    className="inline-flex items-center gap-1.5 text-xs"
                  >
                    {copiedWinners ? (
                      <>
                        <CheckIcon
                          className="size-4 text-emerald-400"
                          aria-hidden="true"
                        />
                        Copied
                      </>
                    ) : (
                      <>
                        <ClipboardDocumentIcon
                          className="size-4"
                          aria-hidden="true"
                        />
                        Copy list
                      </>
                    )}
                  </Button>
                  <Button
                    variant="ghost"
                    danger
                    onClick={handleHardReset}
                    className="inline-flex items-center gap-1.5 text-xs"
                  >
                    <TrashIcon className="size-4" aria-hidden="true" />
                    Reset raffle
                  </Button>
                </div>
              )}
            </div>

            {winners.length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center py-12 text-center">
                <TrophyIcon
                  className="size-6 text-zinc-600 mb-2"
                  aria-hidden="true"
                />
                <p className="text-sm font-medium text-zinc-300">
                  No winners drawn yet
                </p>
                <p className="mt-1 text-sm text-zinc-400">
                  Hit Run Raffle above to draw your first winner from the
                  checked-in crowd.
                </p>
              </div>
            ) : (
              <ul role="list" className="divide-y divide-white/10 mt-1">
                {winners.map((winner) => (
                  <li
                    key={winner.id}
                    className="flex flex-wrap items-center justify-between gap-3 py-3.5"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center justify-center rounded-full bg-white/5 px-2 py-0.5 text-xs font-medium tabular-nums text-zinc-300 ring-1 ring-inset ring-white/10">
                          #{winner.round}
                        </span>
                        <span className="font-medium text-white truncate">
                          {winner.entry.name}
                        </span>
                        <StatusPill
                          color={winner.status === "won" ? "emerald" : "amber"}
                          dot
                        >
                          {winner.status === "won" ? "Winner" : "Skipped"}
                        </StatusPill>
                        {winner.prize && (
                          <StatusPill color="rose">{winner.prize}</StatusPill>
                        )}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-400">
                        <span>{winner.entry.email}</span>
                        <span className="tabular-nums">
                          {formatDrawnTime(winner.drawnAt)}
                        </span>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      <Button
                        variant="ghost"
                        onClick={() => handleToggleWinnerStatus(winner.id)}
                        className="text-xs"
                      >
                        {winner.status === "won"
                          ? "Mark skipped"
                          : "Mark winner"}
                      </Button>
                      <Button
                        variant="ghost"
                        danger
                        onClick={() => handleRemoveWinner(winner.id)}
                        className="text-xs"
                        title="Remove from history and make eligible again"
                      >
                        Remove
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}
