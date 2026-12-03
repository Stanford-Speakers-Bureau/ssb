import type { RaffleEntry, TicketTypeKey } from "./types";

const KNOWN_TICKET_TYPES = new Set<TicketTypeKey>([
  "STANDARD",
  "VIP",
  "EXTERNAL",
  "STANDBY",
]);

export function normalizeTicketType(raw: string | null | undefined): TicketTypeKey {
  const upper = raw?.trim().toUpperCase();
  if (upper && KNOWN_TICKET_TYPES.has(upper as TicketTypeKey)) {
    return upper as TicketTypeKey;
  }
  return "STANDARD";
}

/**
 * Resolve a clean display name for a checked-in attendee.
 * Prefers the ticket name, then Stanford SSO profile display name, then a
 * prettified email local-part fallback so every pill has a readable label.
 */
export function formatDisplayName(
  ticketName: string | null | undefined,
  profileDisplayName: string | null | undefined,
  email: string,
): string {
  const cleanedTicketName = ticketName?.trim();
  if (cleanedTicketName) return cleanedTicketName;

  const cleanedProfileName = profileDisplayName?.trim();
  if (cleanedProfileName) return cleanedProfileName;

  const localPart = email.split("@")[0]?.trim() ?? "";
  if (!localPart) return "Guest";

  const prettified = localPart
    .replace(/[._-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");

  return prettified || "Guest";
}

/**
 * Mask an email for big-screen / projector display (e.g. `jane.doe@stanford.edu` -> `ja***@stanford.edu`).
 */
export function maskEmail(email: string): string {
  const trimmed = email.trim();
  const atIndex = trimmed.indexOf("@");
  if (atIndex <= 0) return trimmed;
  const local = trimmed.slice(0, atIndex);
  const domain = trimmed.slice(atIndex + 1);
  if (local.length <= 2) {
    return `${local[0] ?? "*"}***@${domain}`;
  }
  return `${local.slice(0, 2)}***@${domain}`;
}

/**
 * Filter checked-in entries by allowed ticket types and optional exclusion list.
 */
export function getEligibleEntries(
  entries: RaffleEntry[],
  excludedIds: ReadonlySet<string>,
  allowedTypes: ReadonlySet<TicketTypeKey>,
): RaffleEntry[] {
  return entries.filter(
    (entry) => !excludedIds.has(entry.id) && allowedTypes.has(entry.type),
  );
}

/**
 * Cryptographically unbiased uniform integer in `[0, length)`.
 * Uses rejection sampling over `crypto.getRandomValues` when available.
 */
export function pickRandomIndex(
  length: number,
  randomUint32?: () => number,
): number {
  if (!Number.isInteger(length) || length <= 0) {
    throw new RangeError("length must be a positive integer");
  }
  if (length === 1) return 0;

  const nextUint32 =
    randomUint32 ??
    (() => {
      if (
        typeof globalThis.crypto !== "undefined" &&
        typeof globalThis.crypto.getRandomValues === "function"
      ) {
        const buf = new Uint32Array(1);
        globalThis.crypto.getRandomValues(buf);
        return buf[0]!;
      }
      return Math.floor(Math.random() * 0x100000000) >>> 0;
    });

  const maxRange = 0x100000000;
  const limit = maxRange - (maxRange % length);

  let value = nextUint32();
  while (value >= limit) {
    value = nextUint32();
  }
  return value % length;
}

export function pickRandomEntry(
  pool: readonly RaffleEntry[],
  randomUint32?: () => number,
): RaffleEntry | null {
  if (pool.length === 0) return null;
  return pool[pickRandomIndex(pool.length, randomUint32)] ?? null;
}

export type HypeStep = {
  entry: RaffleEntry;
  /** Milliseconds from the start of the hype ticker when this name should appear. */
  atMs: number;
  /** Progress ratio 0..1 (1 = final winning slot). */
  progress: number;
  isFinal: boolean;
};

/**
 * Build a dramatic decelerating ticker sequence for the raffle hype animation.
 * Names flip rapidly at first and slow down agonizingly on the final beats before
 * locking onto the exact pre-selected winner.
 */
export function buildHypeSequence(
  pool: readonly RaffleEntry[],
  winner: RaffleEntry,
  options?: {
    totalSteps?: number;
    durationMs?: number;
    randomUint32?: () => number;
  },
): HypeStep[] {
  const totalSteps = Math.max(8, options?.totalSteps ?? 34);
  const durationMs = Math.max(1500, options?.durationMs ?? 4200);
  const rand = options?.randomUint32;

  const nonWinners = pool.filter((item) => item.id !== winner.id);
  const steps: HypeStep[] = [];
  let prevId: string | null = null;

  // Build nonlinear timestamps: dense at start, stretched dramatically near the end
  // Use t = p^2.45 so the final 3 steps take ~280ms, ~420ms, ~620ms of pure suspense!
  const timestamps: number[] = [];
  for (let i = 0; i < totalSteps; i++) {
    const p = i / (totalSteps - 1);
    timestamps.push(Math.round(Math.pow(p, 2.45) * durationMs));
  }

  for (let i = 0; i < totalSteps; i++) {
    const isFinal = i === totalSteps - 1;
    const progress = i / (totalSteps - 1);

    let chosen: RaffleEntry;
    if (isFinal || nonWinners.length === 0) {
      chosen = winner;
    } else {
      // Avoid flashing the actual winner in the final 2 decoy slots before landing on them,
      // and avoid immediate consecutive duplicates when possible.
      const nearEnd = i >= totalSteps - 3;
      const candidates = nearEnd
        ? nonWinners.filter((e) => e.id !== prevId)
        : pool.filter((e) => e.id !== prevId);

      const source =
        candidates.length > 0
          ? candidates
          : nearEnd
            ? nonWinners
            : pool;
      chosen = source[pickRandomIndex(source.length, rand)]!;
    }

    prevId = chosen.id;
    steps.push({
      entry: chosen,
      atMs: timestamps[i]!,
      progress,
      isFinal,
    });
  }

  return steps;
}

export type SlotReel = {
  items: RaffleEntry[];
  /** Starting reel row index (centered in payline at t = 0). */
  startIndex: number;
  /** Final winning row index (centered in payline when reel stops). */
  winnerIndex: number;
};

/**
 * Build a long continuous vertical slot-machine reel strip that spins through
 * dozens of checked-in attendees and lands cleanly on the pre-selected winner,
 * with populated buffer rows both above the start and below the landing slot.
 */
export function buildSlotReel(
  pool: readonly RaffleEntry[],
  winner: RaffleEntry,
  options?: {
    spinRows?: number;
    bufferBefore?: number;
    bufferAfter?: number;
    randomUint32?: () => number;
  },
): SlotReel {
  const spinRows = Math.max(12, options?.spinRows ?? 76);
  const bufferBefore = Math.max(3, options?.bufferBefore ?? 5);
  const bufferAfter = Math.max(3, options?.bufferAfter ?? 6);
  const rand = options?.randomUint32;

  const winnerIndex = bufferBefore + spinRows;
  const totalLength = winnerIndex + 1 + bufferAfter;
  const nonWinners = pool.filter((item) => item.id !== winner.id);

  const items: RaffleEntry[] = [];
  let prevId: string | null = null;

  for (let i = 0; i < totalLength; i++) {
    let chosen: RaffleEntry;
    if (i === winnerIndex || nonWinners.length === 0) {
      chosen = winner;
    } else {
      // Keep the immediate neighborhood around the winning slot free of premature
      // winner flashes so the landing feels unmistakable and suspenseful.
      const nearWinner = Math.abs(i - winnerIndex) <= 3;
      const basePool = nearWinner ? nonWinners : pool;
      const noRepeat = basePool.filter((e) => e.id !== prevId);
      const source = noRepeat.length > 0 ? noRepeat : basePool;
      chosen = source[pickRandomIndex(source.length, rand)]!;
    }
    prevId = chosen.id;
    items.push(chosen);
  }

  return {
    items,
    startIndex: bufferBefore,
    winnerIndex,
  };
}

/**
 * C1-continuous slot-drum motion profile: brisk launch -> blazing cruise ->
 * agonizing deceleration -> subtle mechanical detent overshoot & settle onto `winnerIndex`.
 */
export function evaluateSlotReelPosition(
  u: number,
  startIndex: number,
  winnerIndex: number,
): number {
  const clamped = u <= 0 ? 0 : u >= 1 ? 1 : u;
  const span = winnerIndex - startIndex;
  if (span <= 0) return winnerIndex;

  const overshoot = 0.16;
  const peakSpan = span + overshoot;
  const accelEnd = 0.07;
  const decelEnd = 0.945;
  const power = 2.6;

  // Solve for C1 velocity continuity at accelEnd:
  // 2*c / accelEnd = (1 - c) * power / (decelEnd - accelEnd)
  const k = (power * accelEnd) / (2 * (decelEnd - accelEnd));
  const c = k / (1 + k);

  if (clamped < accelEnd) {
    const t = clamped / accelEnd;
    return startIndex + peakSpan * c * t * t;
  }

  if (clamped < decelEnd) {
    const t = (clamped - accelEnd) / (decelEnd - accelEnd);
    const eased = 1 - (1 - c) * Math.pow(1 - t, power);
    return startIndex + peakSpan * eased;
  }

  // Smooth detent settle from winnerIndex + overshoot back to exact winnerIndex
  const settleT = (clamped - decelEnd) / (1 - decelEnd);
  const settleFactor = 0.5 * (1 + Math.cos(Math.PI * settleT));
  return winnerIndex + overshoot * settleFactor;
}
