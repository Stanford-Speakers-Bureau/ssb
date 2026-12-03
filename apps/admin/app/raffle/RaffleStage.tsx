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
  clearPile: () => void;
  launchConfetti: (waves?: number) => void;
  highlightEntry: (entryId: string) => void;
};

type RaffleStageProps = {
  entries: RaffleEntry[];
  newArrivals: RaffleEntry[];
  phase: RafflePhase;
  hypeProgress: number;
  winnerEntry: RaffleEntry | null;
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
      winnerEntry,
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
    const reducedMotionRef = useRef<boolean>(reducedMotion);
    const spawnTimerRef = useRef<number>(0);
    const initialFillRemainingRef = useRef<number>(0);

    // Measure text accurately using canvas context
    const measurePillSize = (
      ctx: CanvasRenderingContext2D | null,
      label: string,
      isVip: boolean,
    ): { w: number; h: number } => {
      const h = 40;
      if (!ctx) {
        return { w: Math.min(250, Math.max(96, label.length * 9 + 46)), h };
      }
      ctx.save();
      ctx.font = '600 14px "Inter", system-ui, -apple-system, sans-serif';
      const textWidth = ctx.measureText(label).width;
      ctx.restore();
      const extra = isVip ? 54 : 42;
      return { w: Math.ceil(textWidth + extra), h };
    };

    const spawnEntry = (
      entry: RaffleEntry,
      opts?: { isNewArrival?: boolean; x?: number; y?: number },
    ) => {
      const world = worldRef.current;
      if (!world) return;
      const ctx = canvasRef.current?.getContext("2d") ?? null;
      const label = truncateName(entry.name);
      const { w, h } = measurePillSize(ctx, label, entry.type === "VIP");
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

      // Rebuild shuffled deck whenever eligible pool changes significantly
      const nextIds = new Set(entries.map((e) => e.id));
      const poolChanged =
        prevIds.size !== nextIds.size ||
        entries.some((e) => !prevIds.has(e.id));

      if (poolChanged) {
        deckRef.current = shuffleCopy(entries);
        // Kick off a quick waterfall fill if the pit is currently light
        const world = worldRef.current;
        if (world && entries.length > 0) {
          const targetFill = Math.min(entries.length, 24);
          if (world.bodies.length < targetFill) {
            initialFillRemainingRef.current = targetFill - world.bodies.length;
          }
        }
        if (world && entries.length === 0) {
          world.clearBodies();
        }
      }
    }, [entries]);

    // Drop newly checked-in live attendees right from the sky!
    useEffect(() => {
      if (newArrivals.length === 0) return;
      const world = worldRef.current;
      if (world && phaseRef.current === "idle") {
        newArrivals.slice(0, 10).forEach((entry, idx) => {
          const spreadX =
            world.width * (0.2 + ((idx + 0.5) / Math.min(newArrivals.length, 10)) * 0.6);
          spawnEntry(entry, {
            isNewArrival: true,
            x: spreadX,
            y: -36 - idx * 32,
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
        // Ensure the pit has enough lively pills swirling even if it was just cleared
        if (world.bodies.length < Math.min(18, entriesRef.current.length)) {
          const needed = Math.min(18, entriesRef.current.length) - world.bodies.length;
          for (let i = 0; i < needed; i++) {
            const next = popNextFromDeck();
            if (next) {
              spawnEntry(next, {
                y: world.height * (0.25 + Math.random() * 0.5),
              });
            }
          }
        }
        if (!reducedMotionRef.current) {
          world.shakePile(0.85);
        }
      } else if (phase === "reveal") {
        world.mode = "celebrate";
        if (winnerEntry) {
          // Ensure winner is present in the stage too
          if (!world.bodies.some((b) => b.entryId === winnerEntry.id)) {
            spawnEntry(winnerEntry, {
              x: world.width * 0.5,
              y: world.height * 0.28,
              isNewArrival: true,
            });
          }
          world.markWinner(winnerEntry.id);
        }
        if (!reducedMotionRef.current) {
          world.radialImpulse(world.width * 0.5, world.height * 0.48, world.width * 0.75, 920);
          world.launchConfettiBurst(1.4);
        }
      } else {
        world.mode = "gravity";
        if (prevPhase === "reveal") {
          world.clearWinnerHighlight();
        }
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [phase, winnerEntry]);

    useEffect(() => {
      hypeProgressRef.current = hypeProgress;
    }, [hypeProgress]);

    useEffect(() => {
      reducedMotionRef.current = reducedMotion;
    }, [reducedMotion]);

    useImperativeHandle(ref, () => ({
      shake() {
        worldRef.current?.shakePile(1.15);
      },
      dropBurst(count = 8) {
        const world = worldRef.current;
        if (!world || entriesRef.current.length === 0) return;
        const n = Math.min(count, Math.max(1, entriesRef.current.length));
        for (let i = 0; i < n; i++) {
          const entry = popNextFromDeck();
          if (!entry) break;
          const slotX =
            world.width * (0.12 + ((i + 0.5) / n) * 0.76) +
            (Math.random() - 0.5) * 32;
          spawnEntry(entry, {
            x: slotX,
            y: -40 - i * 26,
          });
        }
      },
      clearPile() {
        worldRef.current?.clearBodies();
        initialFillRemainingRef.current = 0;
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
        rect.height || 520,
      );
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

      // Seed initial waterfall if entries are already loaded
      if (entriesRef.current.length > 0) {
        deckRef.current = shuffleCopy(entriesRef.current);
        initialFillRemainingRef.current = Math.min(entriesRef.current.length, 24);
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
        if ((currentPhase === "hype" || currentPhase === "reveal") && !reducedMotionRef.current) {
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
          currentPhase === "reveal" ? 0.42 : currentPhase === "hype" ? 0.72 : 1;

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
          const fadeOut = p.life > p.maxLife * 0.75
            ? Math.max(0, 1 - (p.life - p.maxLife * 0.75) / (p.maxLife * 0.25))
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

        ctx.save();
        ctx.translate(b.x, b.y);
        ctx.rotate(b.angle);
        ctx.scale(b.scale, b.scale);
        ctx.globalAlpha = b.opacity * (isLit ? 1 : dimFactor);

        const x = -b.w * 0.5;
        const y = -b.h * 0.5;
        const r = b.h * 0.5;

        // Glow / shadow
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

        // Reset shadow for crisp inner layers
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

        // Accent dot or VIP star on the left
        const dotX = x + 16;
        if (b.ticketType === "VIP") {
          ctx.fillStyle = "#fbbf24";
          ctx.font = '700 12px "Inter", system-ui, sans-serif';
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText("★", dotX, 0.5);
        } else {
          ctx.fillStyle = b.isWinner ? "#fbbf24" : palette.dot;
          ctx.beginPath();
          ctx.arc(dotX, 0, 3.8, 0, Math.PI * 2);
          ctx.fill();
        }

        // Attendee Name text
        ctx.fillStyle = b.isWinner ? "#ffffff" : palette.text;
        ctx.font = '600 14px "Inter", system-ui, -apple-system, sans-serif';
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillText(b.label, x + 27, 0.5);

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
            ? 0.14
            : reducedMotionRef.current
              ? 1.4
              : 0.68;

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
