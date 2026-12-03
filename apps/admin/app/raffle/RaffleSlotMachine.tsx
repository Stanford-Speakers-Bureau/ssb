"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { BoltIcon, SparklesIcon, TrophyIcon } from "@heroicons/react/16/solid";
import { PILL_PALETTES } from "./physics";
import { evaluateSlotReelPosition, type SlotReel } from "./raffle-selection";
import type { RaffleEntry } from "./types";

type RaffleSlotMachineProps = {
  reel: SlotReel;
  stageMode: boolean;
  reducedMotion: boolean;
  prizeLabel: string | null;
  poolCount: number;
  onTick?: (entry: RaffleEntry, progress: number) => void;
  onLockIn?: (winner: RaffleEntry) => void;
  onComplete: () => void;
};

const MARQUEE_BULB_COUNT = 18;

function hashEntryPalette(entryId: string): number {
  let hash = 0;
  for (let i = 0; i < entryId.length; i++) {
    hash = (hash * 31 + entryId.charCodeAt(i)) | 0;
  }
  return Math.abs(hash) % PILL_PALETTES.length;
}

export function RaffleSlotMachine({
  reel,
  stageMode,
  reducedMotion,
  prizeLabel,
  poolCount,
  onTick,
  onLockIn,
  onComplete,
}: RaffleSlotMachineProps) {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const [viewportHeight, setViewportHeight] = useState<number>(
    stageMode ? 580 : 380,
  );
  const [scrollPos, setScrollPos] = useState<number>(reel.startIndex);
  const [progress, setProgress] = useState<number>(0);
  const [locked, setLocked] = useState<boolean>(false);
  const [tickPulse, setTickPulse] = useState<number>(0);

  const onTickRef = useRef(onTick);
  const onLockInRef = useRef(onLockIn);
  const onCompleteRef = useRef(onComplete);

  useEffect(() => {
    onTickRef.current = onTick;
    onLockInRef.current = onLockIn;
    onCompleteRef.current = onComplete;
  }, [onTick, onLockIn, onComplete]);

  // Measure available reel drum height dynamically so 7-9 rows always fill the viewport cleanly
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const sync = () => {
      const h = el.getBoundingClientRect().height;
      if (h > 120) {
        setViewportHeight(h);
      }
    };
    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Run smooth 60fps slot drum spin -> detent settle -> golden lock-in -> reveal callback
  useEffect(() => {
    const launchMs = reducedMotion ? 160 : 520;
    const spinMs = reducedMotion ? 1400 : 6900;
    const lockHoldMs = reducedMotion ? 320 : 720;

    let rafId = 0;
    const startTs = performance.now();
    let lastNotchedIndex = reel.startIndex;
    let didLock = false;
    let didComplete = false;

    const frame = (now: number) => {
      const elapsed = now - startTs;

      if (elapsed < launchMs) {
        // Gentle pull-back anticipation before launching into the spin
        const launchU = elapsed / launchMs;
        const pullback = Math.sin(launchU * Math.PI) * 0.25;
        setScrollPos(reel.startIndex - pullback);
        setProgress(launchU * 0.04);
        rafId = requestAnimationFrame(frame);
        return;
      }

      const spinElapsed = elapsed - launchMs;
      if (spinElapsed < spinMs) {
        const u = Math.min(1, spinElapsed / spinMs);
        const pos = evaluateSlotReelPosition(u, reel.startIndex, reel.winnerIndex);
        const overallProgress = 0.04 + u * 0.92;
        setScrollPos(pos);
        setProgress(overallProgress);

        const notched = Math.max(
          0,
          Math.min(reel.items.length - 1, Math.round(pos)),
        );
        if (notched !== lastNotchedIndex) {
          lastNotchedIndex = notched;
          setTickPulse((n) => n + 1);
          const currentEntry = reel.items[notched];
          if (currentEntry) {
            onTickRef.current?.(currentEntry, u);
          }
        }

        rafId = requestAnimationFrame(frame);
        return;
      }

      // Snap exact center and hold for dramatic golden lock-in moment
      if (!didLock) {
        didLock = true;
        setScrollPos(reel.winnerIndex);
        setProgress(1);
        setLocked(true);
        const winnerEntry = reel.items[reel.winnerIndex];
        if (winnerEntry) {
          onLockInRef.current?.(winnerEntry);
        }
      }

      if (spinElapsed - spinMs < lockHoldMs) {
        rafId = requestAnimationFrame(frame);
        return;
      }

      if (!didComplete) {
        didComplete = true;
        onCompleteRef.current();
      }
    };

    rafId = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(rafId);
  }, [reel, reducedMotion]);

  // Choose an odd number of visible rows (7 normal, 9 in large/stage mode)
  const visibleRows = stageMode || viewportHeight >= 490 ? 9 : 7;
  const rowHeight = Math.max(46, Math.floor(viewportHeight / visibleRows));
  const halfVisible = Math.ceil(visibleRows / 2) + 1;

  const centerIndex = Math.round(scrollPos);
  const startRender = Math.max(0, centerIndex - halfVisible);
  const endRender = Math.min(reel.items.length - 1, centerIndex + halfVisible);

  const visibleSlice = useMemo(() => {
    const rows: Array<{ index: number; entry: RaffleEntry }> = [];
    for (let i = startRender; i <= endRender; i++) {
      const entry = reel.items[i];
      if (entry) {
        rows.push({ index: i, entry });
      }
    }
    return rows;
  }, [reel.items, startRender, endRender]);

  const stageLabel = locked
    ? "Winner locked in!"
    : progress < 0.08
      ? `Spinning ${poolCount.toLocaleString()} checked-in ${
          poolCount === 1 ? "attendee" : "attendees"
        }…`
      : progress < 0.45
        ? "Who’s it gonna be?!"
        : progress < 0.78
          ? "Slowing down…"
          : "Hold your breath…";

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center px-3 py-14 sm:px-6 sm:py-16"
    >
      <div
        className={`relative flex w-full flex-col ${
          stageMode
            ? "h-[82vh] max-h-[900px] max-w-[92vw]"
            : "h-[84%] max-h-[680px] max-w-5xl"
        }`}
      >
        {/* Outer pulsing halo */}
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute -inset-3 rounded-[2rem] border transition-colors duration-300 ${
            locked
              ? "border-amber-400/70 shadow-[0_0_90px_rgba(251,191,36,0.35)]"
              : "animate-raffle-ring border-rose-500/40"
          }`}
        />

        {/* Slot Machine Cabinet */}
        <div
          className={`relative flex h-full w-full flex-col overflow-hidden rounded-3xl border bg-zinc-950/92 shadow-[0_0_110px_rgba(244,63,94,0.30)] backdrop-blur-xl transition-colors duration-300 ${
            locked ? "border-amber-400/60" : "border-white/15"
          }`}
        >
          {/* Top Marquee Chase Bulbs */}
          <div
            aria-hidden="true"
            className="flex items-center justify-between gap-2 border-b border-white/10 bg-zinc-900/90 px-4 py-2 sm:px-6"
          >
            {Array.from({ length: MARQUEE_BULB_COUNT }).map((_, i) => {
              const lit = locked || (i + tickPulse) % 3 === 0;
              return (
                <span
                  key={i}
                  className={`size-2 rounded-full transition-all duration-100 ${
                    locked
                      ? "bg-amber-300 shadow-[0_0_10px_rgba(251,191,36,0.95)] scale-110"
                      : lit
                        ? i % 2 === 0
                          ? "bg-rose-400 shadow-[0_0_8px_rgba(244,63,94,0.9)]"
                          : "bg-amber-300 shadow-[0_0_8px_rgba(251,191,36,0.85)]"
                        : "bg-white/15"
                  }`}
                />
              );
            })}
          </div>

          {/* Cabinet Header Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-zinc-950/80 px-5 py-3 sm:px-7">
            <div
              className={`inline-flex items-center gap-2 rounded-full px-3.5 py-1 text-xs sm:text-sm font-semibold ring-1 ring-inset transition-colors ${
                locked
                  ? "bg-amber-500/20 text-amber-200 ring-amber-400/50"
                  : "bg-rose-500/15 text-rose-200 ring-rose-500/35"
              }`}
            >
              {locked ? (
                <SparklesIcon
                  className="size-4 text-amber-300"
                  aria-hidden="true"
                />
              ) : (
                <BoltIcon
                  className="size-4 text-rose-400 animate-pulse"
                  aria-hidden="true"
                />
              )}
              <span>{stageLabel}</span>
            </div>

            {prizeLabel && (
              <div className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/15 px-3 py-1 text-xs sm:text-sm font-medium text-amber-200 ring-1 ring-inset ring-amber-400/35">
                <TrophyIcon
                  className="size-3.5 text-amber-400"
                  aria-hidden="true"
                />
                <span>{prizeLabel}</span>
              </div>
            )}
          </div>

          {/* Cylindrical Slot Reel Drum Viewport */}
          <div
            ref={viewportRef}
            className="relative flex-1 overflow-hidden bg-linear-to-b from-black/60 via-zinc-900/35 to-black/60"
          >
            {/* Subtle side metallic track rails */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 left-0 w-1.5 bg-linear-to-b from-white/5 via-white/20 to-white/5"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 right-0 w-1.5 bg-linear-to-b from-white/5 via-white/20 to-white/5"
            />

            {/* Center Payline Window */}
            <div
              aria-hidden="true"
              style={{ height: `${rowHeight + 10}px` }}
              className={`pointer-events-none absolute inset-x-3 sm:inset-x-6 top-1/2 z-10 -translate-y-1/2 rounded-2xl border-2 transition-all duration-200 ${
                locked
                  ? "border-amber-400 bg-amber-400/15 shadow-[0_0_65px_rgba(251,191,36,0.38),inset_0_0_28px_rgba(251,191,36,0.18)]"
                  : "border-rose-400/75 bg-rose-500/[0.09] shadow-[0_0_50px_rgba(244,63,94,0.28),inset_0_0_24px_rgba(244,63,94,0.12)]"
              }`}
            />

            {/* Left & Right Mechanical Payline Pointer Chevrons */}
            <div
              aria-hidden="true"
              key={`left-${tickPulse}`}
              className={`pointer-events-none absolute left-1.5 sm:left-3 top-1/2 z-30 -translate-y-1/2 transition-transform duration-75 ${
                locked ? "scale-115" : ""
              }`}
            >
              <svg
                width="26"
                height="28"
                viewBox="0 0 26 28"
                className={
                  locked
                    ? "fill-amber-400 drop-shadow-[0_0_12px_rgba(251,191,36,0.9)]"
                    : "fill-rose-500 drop-shadow-[0_0_10px_rgba(244,63,94,0.85)]"
                }
              >
                <polygon points="0,2 24,14 0,26" />
              </svg>
            </div>
            <div
              aria-hidden="true"
              key={`right-${tickPulse}`}
              className={`pointer-events-none absolute right-1.5 sm:right-3 top-1/2 z-30 -translate-y-1/2 transition-transform duration-75 ${
                locked ? "scale-115" : ""
              }`}
            >
              <svg
                width="26"
                height="28"
                viewBox="0 0 26 28"
                className={
                  locked
                    ? "fill-amber-400 drop-shadow-[0_0_12px_rgba(251,191,36,0.9)]"
                    : "fill-rose-500 drop-shadow-[0_0_10px_rgba(244,63,94,0.85)]"
                }
              >
                <polygon points="26,2 2,14 26,26" />
              </svg>
            </div>

            {/* Virtualized 3D Cylindrical Drum Rows */}
            <div className="relative h-full w-full">
              {visibleSlice.map(({ index, entry }) => {
                const delta = index - scrollPos;
                const absDelta = Math.abs(delta);
                const translateY = delta * rowHeight;
                const isCenter = absDelta < 0.48;
                const scale = Math.max(0.76, 1.04 - absDelta * 0.075);
                const opacity = Math.max(0.14, 1 - absDelta * 0.21);
                const palette = PILL_PALETTES[hashEntryPalette(entry.id)]!;

                return (
                  <div
                    key={index}
                    style={{
                      height: `${rowHeight}px`,
                      transform: `translate3d(0, calc(-50% + ${translateY.toFixed(2)}px), 0) scale(${scale.toFixed(4)})`,
                      opacity: Number(opacity.toFixed(3)),
                    }}
                    className="absolute inset-x-0 top-1/2 flex items-center justify-center px-10 sm:px-16 will-change-transform"
                  >
                    <div
                      className={`flex w-full max-w-4xl items-center justify-center gap-3.5 rounded-xl px-4 py-1.5 transition-colors ${
                        isCenter && locked
                          ? "text-amber-50"
                          : isCenter
                            ? "text-white"
                            : "text-zinc-300"
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        style={{
                          backgroundColor:
                            isCenter && locked ? "#fbbf24" : palette.dot,
                          boxShadow: isCenter
                            ? `0 0 12px ${locked ? "rgba(251,191,36,0.9)" : palette.glow}`
                            : "none",
                        }}
                        className={`shrink-0 rounded-full ${
                          isCenter ? "size-3 sm:size-3.5" : "size-2"
                        }`}
                      />
                      <span
                        className={`truncate font-serif font-semibold tracking-tight ${
                          stageMode
                            ? isCenter
                              ? "text-4xl sm:text-6xl lg:text-7xl"
                              : "text-2xl sm:text-4xl lg:text-5xl"
                            : isCenter
                              ? "text-3xl sm:text-5xl"
                              : "text-xl sm:text-3xl"
                        }`}
                      >
                        {entry.name}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Cylindrical Top & Bottom Drum Vignette Masks */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 z-20 h-[28%] bg-linear-to-b from-zinc-950 via-zinc-950/80 to-transparent"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bottom-0 z-20 h-[28%] bg-linear-to-t from-zinc-950 via-zinc-950/80 to-transparent"
            />
          </div>

          {/* Bottom Progress Bar & Marquee Rail */}
          <div className="border-t border-white/10 bg-zinc-900/90 px-5 py-3 sm:px-7">
            <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
              <div
                className={`h-full rounded-full transition-[width] duration-75 ${
                  locked
                    ? "bg-linear-to-r from-amber-400 via-yellow-300 to-amber-400"
                    : "bg-linear-to-r from-rose-500 via-amber-400 to-emerald-400"
                }`}
                style={{
                  width: `${Math.max(4, Math.round(progress * 100))}%`,
                }}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
