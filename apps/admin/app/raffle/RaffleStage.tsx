"use client";

import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
} from "react";
import {
  PILL_PALETTES,
  RafflePhysicsWorld,
  type PillBody,
} from "./physics";
import type { RaffleEntry, RafflePhase } from "./types";

export type RaffleStageHandle = {
  shake: () => void;
  dropBurst: (count?: number) => void;
  clearPile: (refill?: boolean) => void;
  launchConfetti: (waves?: number) => void;
  highlightEntry: (entryId: string) => void;
};

type RaffleStageProps = {
  entries: RaffleEntry[];
  newArrivals: RaffleEntry[];
  phase: RafflePhase;
  hypeProgress: number;
  stageMode: boolean;
  reducedMotion: boolean;
  onConsumeArrivals?: () => void;
};

function truncateName(name: string, maxChars = 22): string {
  const trimmed = name.trim();
  if (trimmed.length <= maxChars) return trimmed;
  return `${trimmed.slice(0, maxChars - 1).trimEnd()}…`;
}

function shuffleCopy<T>(items: readonly T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = copy[i]!;
    copy[i] = copy[j]!;
    copy[j] = tmp;
  }
  return copy;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

export const RaffleStage = forwardRef<RaffleStageHandle, RaffleStageProps>(
  function RaffleStage(
    {
      entries,
      newArrivals,
      phase,
      hypeProgress,
      stageMode,
      reducedMotion,
      onConsumeArrivals,
    },
    ref,
  ) {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const worldRef = useRef<RafflePhysicsWorld | null>(null);

    const entriesRef = useRef<RaffleEntry[]>(entries);
    const deckRef = useRef<RaffleEntry[]>([]);
    const phaseRef = useRef<RafflePhase>(phase);
    const hypeProgressRef = useRef<number>(hypeProgress);
    const stageModeRef = useRef<boolean>(stageMode);
    const reducedMotionRef = useRef<boolean>(reducedMotion);
    const spawnTimerRef = useRef<number>(0);
    const initialFillRemainingRef = useRef<number>(0);

    const getPillMetrics = (isStage: boolean) => ({
      h: isStage ? 52 : 42,
      fontSize: isStage ? 17 : 14,
      dotOffset: isStage ? 20 : 16,
      dotRadius: isStage ? 4.4 : 3.8,
      textOffset: isStage ? 34 : 28,
      extraPadding: isStage ? 54 : 44,
    });

    // Measure text accurately using canvas context (uniform across all attendees — never reveals ticket type)
    const measurePillSize = (
      ctx: CanvasRenderingContext2D | null,
      label: string,
      isStage: boolean,
    ): { w: number; h: number } => {
      const m = getPillMetrics(isStage);
      if (!ctx) {
        const charWidth = isStage ? 10.5 : 8.8;
        return {
          w: Math.min(isStage ? 340 : 260, Math.max(100, label.length * charWidth + m.extraPadding)),
          h: m.h,
        };
      }
      ctx.save();
      ctx.font = `600 ${m.fontSize}px "Inter", system-ui, -apple-system, sans-serif`;
      const textWidth = ctx.measureText(label).width;
      ctx.restore();
      return { w: Math.ceil(textWidth + m.extraPadding), h: m.h };
    };

    const getTargetPileCount = (world: RafflePhysicsWorld, poolLen: number): number => {
      if (poolLen === 0) return 0;
      const cap = world.getMaxBodies();
      // Fill 50%+ of the arena cleanly; repeat names gently only if pool is small
      const maxForPool = Math.max(poolLen, Math.min(cap, poolLen * 6));
      return Math.min(Math.floor(cap * 0.92), maxForPool);
    };

    const spawnEntry = (
      entry: RaffleEntry,
      opts?: { isNewArrival?: boolean; x?: number; y?: number },
    ) => {
      const world = worldRef.current;
      if (!world) return;
      const ctx = canvasRef.current?.getContext("2d") ?? null;
      const label = truncateName(entry.name);
      const { w, h } = measurePillSize(ctx, label, stageModeRef.current);
      world.spawnPill({
        entryId: entry.id,
        label,
        ticketType: entry.type,
        width: w,
        height: h,
        isNewArrival: opts?.isNewArrival,
        x: opts?.x,
        y: opts?.y,
      });
    };

    const popNextFromDeck = (): RaffleEntry | null => {
      const pool = entriesRef.current;
      if (pool.length === 0) return null;
      if (deckRef.current.length === 0) {
        deckRef.current = shuffleCopy(pool);
      }
      return deckRef.current.pop() ?? null;
    };

    // Sync props into refs for the animation loop
    useEffect(() => {
      const prevIds = new Set(entriesRef.current.map((e) => e.id));
      entriesRef.current = entries;

      const nextIds = new Set(entries.map((e) => e.id));
      const poolChanged =
        prevIds.size !== nextIds.size ||
        entries.some((e) => !prevIds.has(e.id));

      if (poolChanged) {
        deckRef.current = shuffleCopy(entries);
        const world = worldRef.current;
        if (world && entries.length > 0) {
          const targetFill = getTargetPileCount(world, entries.length);
          const activeCount = world.bodies.filter((b) => !b.retiring).length;
          if (activeCount < targetFill) {
            initialFillRemainingRef.current = targetFill - activeCount;
          }
        }
        if (world && entries.length === 0) {
          world.clearBodies();
        }
      }
    }, [entries]);

    // Sync stageMode into physics world & top up the pile to fill 50%+ of fullscreen stage
    useEffect(() => {
      stageModeRef.current = stageMode;
      const world = worldRef.current;
      if (!world) return;
      world.setStageMode(stageMode);

      if (phaseRef.current === "idle" && entriesRef.current.length > 0) {
        const targetFill = getTargetPileCount(world, entriesRef.current.length);
        const activeCount = world.bodies.filter((b) => !b.retiring).length;
        if (activeCount < targetFill) {
          initialFillRemainingRef.current = Math.max(
            initialFillRemainingRef.current,
            targetFill - activeCount,
          );
        }
      }
    }, [stageMode]);

    // Drop newly checked-in live attendees right from the sky!
    useEffect(() => {
      if (newArrivals.length === 0) return;
      const world = worldRef.current;
      if (world && phaseRef.current === "idle") {
        const pillH = getPillMetrics(stageModeRef.current).h;
        const batch = newArrivals.slice(0, 10);
        batch.forEach((entry, idx) => {
          const spreadX =
            world.width * (0.16 + ((idx + 0.5) / batch.length) * 0.68);
          spawnEntry(entry, {
            isNewArrival: true,
            x: spreadX,
            y: -pillH - idx * (pillH + 18),
          });
        });
      }
      onConsumeArrivals?.();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [newArrivals]);

    // Handle phase transitions on the physics engine
    useEffect(() => {
      const prevPhase = phaseRef.current;
      phaseRef.current = phase;
      const world = worldRef.current;
      if (!world) return;

      if (phase === "hype") {
        world.clearWinnerHighlight();
        world.mode = reducedMotionRef.current ? "gravity" : "vortex";
        const minVortex = Math.min(24, entriesRef.current.length);
        const activeCount = world.bodies.filter((b) => !b.retiring).length;
        if (activeCount < minVortex) {
          const needed = minVortex - activeCount;
          for (let i = 0; i < needed; i++) {
            const next = popNextFromDeck();
            if (next) {
              const angle = (i / Math.max(1, needed)) * Math.PI * 2;
              const radius = Math.min(world.width, world.height) * 0.4;
              spawnEntry(next, {
                x: world.width * 0.5 + Math.cos(angle) * radius,
                y: world.height * 0.5 + Math.sin(angle) * radius,
              });
            }
          }
        }
        if (!reducedMotionRef.current) {
          world.shakePile(0.85);
        }
      } else if (phase === "reveal") {
        world.mode = "celebrate";
        if (!reducedMotionRef.current) {
          world.radialImpulse(
            world.width * 0.5,
            world.height * 0.48,
            Math.max(world.width, world.height),
            640,
          );
          world.launchConfettiBurst(1.5);
        }
        world.retireAllBodies();
      } else {
        world.mode = "gravity";
        if (prevPhase === "reveal" || prevPhase === "hype") {
          world.clearWinnerHighlight();
          if (entriesRef.current.length > 0) {
            initialFillRemainingRef.current = getTargetPileCount(
              world,
              entriesRef.current.length,
            );
          }
        }
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [phase]);

    useEffect(() => {
      hypeProgressRef.current = hypeProgress;
    }, [hypeProgress]);

    useEffect(() => {
      reducedMotionRef.current = reducedMotion;
    }, [reducedMotion]);

    useImperativeHandle(ref, () => ({
      shake() {
        worldRef.current?.shakePile(1.1);
      },
      dropBurst(count = 10) {
        const world = worldRef.current;
        if (!world || entriesRef.current.length === 0) return;
        const pillH = getPillMetrics(stageModeRef.current).h;
        const n = Math.min(count, Math.max(1, entriesRef.current.length));
        for (let i = 0; i < n; i++) {
          const entry = popNextFromDeck();
          if (!entry) break;
          const slotX =
            world.width * (0.12 + ((i + 0.5) / n) * 0.76) +
            (Math.random() - 0.5) * 24;
          spawnEntry(entry, {
            x: slotX,
            y: -pillH - i * (pillH + 18),
          });
        }
      },
      clearPile(refill = false) {
        const world = worldRef.current;
        world?.clearBodies();
        initialFillRemainingRef.current =
          refill && world && entriesRef.current.length > 0
            ? getTargetPileCount(world, entriesRef.current.length)
            : 0;
      },
      launchConfetti(waves = 1) {
        if (!reducedMotionRef.current) {
          worldRef.current?.launchConfettiBurst(waves);
        }
      },
      highlightEntry(entryId: string) {
        worldRef.current?.highlightEntry(entryId);
      },
    }));

    // Main Canvas + Physics Loop
    useEffect(() => {
      const container = containerRef.current;
      const canvas = canvasRef.current;
      if (!container || !canvas) return;

      const rect = container.getBoundingClientRect();
      const world = new RafflePhysicsWorld(
        rect.width || 900,
        rect.height || 560,
      );
      world.setStageMode(stageModeRef.current);
      worldRef.current = world;

      const syncCanvasSize = () => {
        const nextRect = container.getBoundingClientRect();
        const w = Math.max(320, Math.floor(nextRect.width));
        const h = Math.max(280, Math.floor(nextRect.height));
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = Math.floor(w * dpr);
        canvas.height = Math.floor(h * dpr);
        canvas.style.width = `${w}px`;
        canvas.style.height = `${h}px`;
        world.resize(w, h);
      };

      syncCanvasSize();

      if (entriesRef.current.length > 0) {
        deckRef.current = shuffleCopy(entriesRef.current);
        initialFillRemainingRef.current = getTargetPileCount(
          world,
          entriesRef.current.length,
        );
      }

      const resizeObserver = new ResizeObserver(() => {
        syncCanvasSize();
      });
      resizeObserver.observe(container);

      let rafId = 0;
      let lastTs = performance.now();
      let accumulator = 0;
      const fixedStep = 1 / 60;

      const render = (ctx: CanvasRenderingContext2D) => {
        const dpr = canvas.width / Math.max(1, world.width);
        ctx.save();
        ctx.scale(dpr, dpr);

        const w = world.width;
        const h = world.height;
        const currentPhase = phaseRef.current;
        const progress = hypeProgressRef.current;

        // 1. Deep dark stage backdrop with dynamic ambient glow
        ctx.fillStyle = "#09090b";
        ctx.fillRect(0, 0, w, h);

        const glowRadius = Math.max(w, h) * 0.65;
        const radial = ctx.createRadialGradient(
          w * 0.5,
          h * 0.45,
          10,
          w * 0.5,
          h * 0.45,
          glowRadius,
        );
        if (currentPhase === "reveal") {
          radial.addColorStop(0, "rgba(244, 63, 94, 0.24)");
          radial.addColorStop(0.45, "rgba(245, 158, 11, 0.10)");
          radial.addColorStop(1, "rgba(9, 9, 11, 0)");
        } else if (currentPhase === "hype") {
          const intensity = 0.14 + progress * 0.18;
          radial.addColorStop(0, `rgba(244, 63, 94, ${intensity.toFixed(3)})`);
          radial.addColorStop(0.55, "rgba(168, 85, 247, 0.07)");
          radial.addColorStop(1, "rgba(9, 9, 11, 0)");
        } else {
          radial.addColorStop(0, "rgba(244, 63, 94, 0.08)");
          radial.addColorStop(0.6, "rgba(255, 255, 255, 0.015)");
          radial.addColorStop(1, "rgba(9, 9, 11, 0)");
        }
        ctx.fillStyle = radial;
        ctx.fillRect(0, 0, w, h);

        // Subtle architectural dot grid
        ctx.fillStyle = "rgba(255, 255, 255, 0.045)";
        const gridStep = 36;
        for (let gx = gridStep * 0.5; gx < w; gx += gridStep) {
          for (let gy = gridStep * 0.5; gy < h; gy += gridStep) {
            ctx.fillRect(gx, gy, 1.5, 1.5);
          }
        }

        // 2. Rotating spotlight rays during hype & reveal
        if (
          (currentPhase === "hype" || currentPhase === "reveal") &&
          !reducedMotionRef.current
        ) {
          ctx.save();
          ctx.translate(w * 0.5, h * 0.48);
          const rayCount = 12;
          const rotSpeed = currentPhase === "hype" ? 0.5 + progress * 1.4 : 0.25;
          ctx.rotate(world.time * rotSpeed);
          for (let i = 0; i < rayCount; i++) {
            const angle = (i / rayCount) * Math.PI * 2;
            ctx.beginPath();
            ctx.moveTo(0, 0);
            ctx.arc(0, 0, Math.max(w, h) * 0.85, angle, angle + 0.14);
            ctx.closePath();
            ctx.fillStyle =
              currentPhase === "reveal"
                ? i % 2 === 0
                  ? "rgba(251, 191, 36, 0.045)"
                  : "rgba(244, 63, 94, 0.05)"
                : "rgba(244, 63, 94, 0.04)";
            ctx.fill();
          }
          ctx.restore();
        }

        // Subtle stage floor reflection line
        const floorY = h - 10;
        const floorGrad = ctx.createLinearGradient(0, floorY, w, floorY);
        floorGrad.addColorStop(0, "rgba(255, 255, 255, 0)");
        floorGrad.addColorStop(0.5, "rgba(255, 255, 255, 0.12)");
        floorGrad.addColorStop(1, "rgba(255, 255, 255, 0)");
        ctx.strokeStyle = floorGrad;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(16, floorY);
        ctx.lineTo(w - 16, floorY);
        ctx.stroke();

        // 3. Draw falling & stacked name pills
        const pillDimFactor =
          currentPhase === "reveal" ? 0.35 : currentPhase === "hype" ? 0.52 : 1;

        for (const body of world.bodies) {
          drawPill(ctx, body, pillDimFactor);
        }

        // 4. Draw arrival / highlight sparks
        for (const s of world.sparks) {
          ctx.save();
          ctx.globalAlpha = s.alpha;
          ctx.fillStyle = s.color;
          ctx.beginPath();
          ctx.arc(s.x, s.y, s.size, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }

        // 5. Draw celebratory confetti on top
        for (const p of world.confetti) {
          const fadeOut =
            p.life > p.maxLife * 0.75
              ? Math.max(
                  0,
                  1 - (p.life - p.maxLife * 0.75) / (p.maxLife * 0.25),
                )
              : 1;
          ctx.save();
          ctx.globalAlpha = fadeOut;
          ctx.translate(p.x, p.y);
          ctx.rotate(p.angle);
          ctx.scale(1, Math.cos(p.tilt));
          ctx.fillStyle = p.color;
          if (p.shape === "circle") {
            ctx.beginPath();
            ctx.arc(0, 0, p.w * 0.45, 0, Math.PI * 2);
            ctx.fill();
          } else {
            ctx.fillRect(-p.w * 0.5, -p.h * 0.5, p.w, p.h);
          }
          ctx.restore();
        }

        ctx.restore();
      };

      const drawPill = (
        ctx: CanvasRenderingContext2D,
        b: PillBody,
        dimFactor: number,
      ) => {
        const palette = PILL_PALETTES[b.paletteIndex % PILL_PALETTES.length]!;
        const isLit = b.highlight > 0.05 || b.isWinner;
        const isLargePill = b.h >= 48;
        const m = getPillMetrics(isLargePill);

        ctx.save();
        ctx.translate(b.x, b.y);
        ctx.rotate(b.angle);
        ctx.scale(b.scale, b.scale);
        ctx.globalAlpha = b.opacity * (isLit ? 1 : dimFactor);

        const x = -b.w * 0.5;
        const y = -b.h * 0.5;
        // Rounded badge corners hug the OBB collision box tightly for crisp contact visuals
        const r = Math.min(15, b.h * 0.36);

        if (b.isWinner) {
          ctx.shadowColor = "rgba(251, 191, 36, 0.85)";
          ctx.shadowBlur = 24;
        } else if (b.highlight > 0.05) {
          ctx.shadowColor = palette.glow;
          ctx.shadowBlur = 18 * b.highlight;
        } else {
          ctx.shadowColor = "rgba(0, 0, 0, 0.45)";
          ctx.shadowBlur = 10;
          ctx.shadowOffsetY = 4;
        }

        // Solid dark backing so overlapping pills stay crisp & legible
        drawRoundedRect(ctx, x, y, b.w, b.h, r);
        ctx.fillStyle = "#18181b";
        ctx.fill();

        ctx.shadowColor = "transparent";
        ctx.shadowBlur = 0;
        ctx.shadowOffsetY = 0;

        // Color tint fill
        drawRoundedRect(ctx, x, y, b.w, b.h, r);
        ctx.fillStyle = b.isWinner
          ? "rgba(251, 191, 36, 0.34)"
          : b.highlight > 0.2
            ? palette.bgHighlight
            : palette.bg;
        ctx.fill();

        // Top glass specular sheen
        const sheen = ctx.createLinearGradient(0, y, 0, y + b.h * 0.55);
        sheen.addColorStop(0, "rgba(255, 255, 255, 0.16)");
        sheen.addColorStop(1, "rgba(255, 255, 255, 0)");
        drawRoundedRect(ctx, x + 1, y + 1, b.w - 2, b.h * 0.55, r);
        ctx.fillStyle = sheen;
        ctx.fill();

        // Crisp pill border
        drawRoundedRect(ctx, x + 0.75, y + 0.75, b.w - 1.5, b.h - 1.5, r);
        ctx.strokeStyle = b.isWinner
          ? "#fbbf24"
          : b.highlight > 0.2
            ? "#ffffff"
            : palette.border;
        ctx.lineWidth = b.isWinner ? 2.2 : 1.25;
        ctx.stroke();

        // Uniform accent dot on the left (never reveals attendee ticket type)
        const dotX = x + m.dotOffset;
        ctx.fillStyle = b.isWinner ? "#fbbf24" : palette.dot;
        ctx.beginPath();
        ctx.arc(dotX, 0, m.dotRadius, 0, Math.PI * 2);
        ctx.fill();

        // Attendee Name text
        ctx.fillStyle = b.isWinner ? "#ffffff" : palette.text;
        ctx.font = `600 ${m.fontSize}px "Inter", system-ui, -apple-system, sans-serif`;
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillText(b.label, x + m.textOffset, 0.5);

        ctx.restore();
      };

      const tick = (now: number) => {
        const frameDt = Math.min(0.05, Math.max(0, (now - lastTs) / 1000));
        lastTs = now;
        accumulator += frameDt;

        // Ambient sky-drop stream while idle
        if (phaseRef.current === "idle" && entriesRef.current.length > 0) {
          spawnTimerRef.current += frameDt;
          const isInitialFill = initialFillRemainingRef.current > 0;
          const interval = isInitialFill
            ? 0.065
            : reducedMotionRef.current
              ? 1.5
              : 0.72;

          if (spawnTimerRef.current >= interval) {
            spawnTimerRef.current = 0;
            const next = popNextFromDeck();
            if (next) {
              spawnEntry(next);
              if (isInitialFill) {
                initialFillRemainingRef.current--;
              }
            }
          }
        }

        while (accumulator >= fixedStep) {
          world.step(fixedStep);
          accumulator -= fixedStep;
        }

        const ctx = canvas.getContext("2d");
        if (ctx) {
          render(ctx);
        }

        rafId = requestAnimationFrame(tick);
      };

      rafId = requestAnimationFrame(tick);

      return () => {
        cancelAnimationFrame(rafId);
        resizeObserver.disconnect();
        worldRef.current = null;
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Pointer handlers for grabbing/flinging pills on the canvas
    const getCanvasCoords = (e: React.PointerEvent<HTMLCanvasElement>) => {
      const rect = e.currentTarget.getBoundingClientRect();
      return {
        x: e.clientX - rect.left,
        y: e.clientY - rect.top,
      };
    };

    return (
      <div
        ref={containerRef}
        className="relative h-full w-full select-none overflow-hidden"
      >
        <canvas
          ref={canvasRef}
          aria-label="Live checked-in attendees physics stage"
          className="block h-full w-full cursor-grab active:cursor-grabbing touch-none"
          onPointerDown={(e) => {
            if (phase !== "idle") return;
            const { x, y } = getCanvasCoords(e);
            const grabbed = worldRef.current?.pointerDown(x, y);
            if (grabbed) {
              e.currentTarget.setPointerCapture(e.pointerId);
            }
          }}
          onPointerMove={(e) => {
            const { x, y } = getCanvasCoords(e);
            worldRef.current?.pointerMove(x, y);
          }}
          onPointerUp={() => {
            worldRef.current?.pointerUp();
          }}
          onPointerCancel={() => {
            worldRef.current?.pointerUp();
          }}
        />
      </div>
    );
  },
);
