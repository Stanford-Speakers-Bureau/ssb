import { describe, expect, test } from "bun:test";
import {
  buildHypeSequence,
  buildSlotReel,
  evaluateSlotReelPosition,
  formatDisplayName,
  getEligibleEntries,
  maskEmail,
  normalizeTicketType,
  pickRandomEntry,
  pickRandomIndex,
} from "../raffle-selection";
import type { RaffleEntry, TicketTypeKey } from "../types";

const SAMPLE_ENTRIES: RaffleEntry[] = [
  {
    id: "t-1",
    name: "Ada Lovelace",
    email: "ada@stanford.edu",
    type: "STANDARD",
    scanTime: "2026-12-02T18:01:00.000Z",
  },
  {
    id: "t-2",
    name: "Grace Hopper",
    email: "grace@stanford.edu",
    type: "VIP",
    scanTime: "2026-12-02T18:02:00.000Z",
  },
  {
    id: "t-3",
    name: "Alan Turing",
    email: "alan@stanford.edu",
    type: "STANDBY",
    scanTime: "2026-12-02T18:03:00.000Z",
  },
  {
    id: "t-4",
    name: "Katherine Johnson",
    email: "katherine@stanford.edu",
    type: "EXTERNAL",
    scanTime: "2026-12-02T18:04:00.000Z",
  },
];

describe("formatDisplayName", () => {
  test("prefers ticket name over profile display name and email", () => {
    expect(
      formatDisplayName("  Jane Doe  ", "Profile Name", "jdoe@stanford.edu"),
    ).toBe("Jane Doe");
  });

  test("falls back to profile display name when ticket name is blank", () => {
    expect(
      formatDisplayName("   ", "Stanford Student", "student@stanford.edu"),
    ).toBe("Stanford Student");
  });

  test("prettifies email local-part when no name is present", () => {
    expect(formatDisplayName(null, null, "jane.m_doe@stanford.edu")).toBe(
      "Jane M Doe",
    );
  });
});

describe("maskEmail", () => {
  test("masks local part while preserving domain", () => {
    expect(maskEmail("jane.doe@stanford.edu")).toBe("ja***@stanford.edu");
    expect(maskEmail("ab@stanford.edu")).toBe("a***@stanford.edu");
  });
});

describe("normalizeTicketType", () => {
  test("normalizes valid ticket types and defaults unknown values to STANDARD", () => {
    expect(normalizeTicketType("vip")).toBe("VIP");
    expect(normalizeTicketType(" Standby ")).toBe("STANDBY");
    expect(normalizeTicketType("EXTERNAL")).toBe("EXTERNAL");
    expect(normalizeTicketType("unknown")).toBe("STANDARD");
    expect(normalizeTicketType(null)).toBe("STANDARD");
  });
});

describe("getEligibleEntries", () => {
  test("filters by excluded IDs and allowed ticket types", () => {
    const allowed = new Set<TicketTypeKey>(["STANDARD", "VIP"]);
    const excluded = new Set<string>(["t-1"]);
    const eligible = getEligibleEntries(SAMPLE_ENTRIES, excluded, allowed);
    expect(eligible.map((e) => e.id)).toEqual(["t-2"]);
  });
});

describe("pickRandomIndex & pickRandomEntry", () => {
  test("rejects values in the modulo bias tail using rejection sampling", () => {
    // For length = 3, 2^32 % 3 = 1, so limit = 0xFFFFFFFF (4294967295).
    // 0xFFFFFFFF must be rejected; next value 5 yields 5 % 3 = 2.
    const sequence = [0xffffffff, 5];
    let idx = 0;
    const result = pickRandomIndex(3, () => sequence[idx++]!);
    expect(result).toBe(2);
    expect(idx).toBe(2);
  });

  test("returns null for empty pool and single item for size 1", () => {
    expect(pickRandomEntry([])).toBeNull();
    expect(pickRandomEntry([SAMPLE_ENTRIES[0]!])).toEqual(SAMPLE_ENTRIES[0]!);
  });
});

describe("buildHypeSequence", () => {
  test("always lands on the exact pre-selected winner with monotonically increasing decelerating intervals", () => {
    const winner = SAMPLE_ENTRIES[1]!;
    let seed = 42;
    const deterministicRand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed;
    };

    const steps = buildHypeSequence(SAMPLE_ENTRIES, winner, {
      totalSteps: 24,
      durationMs: 3600,
      randomUint32: deterministicRand,
    });

    expect(steps).toHaveLength(24);
    expect(steps[0]!.atMs).toBe(0);
    expect(steps[steps.length - 1]!.entry.id).toBe(winner.id);
    expect(steps[steps.length - 1]!.isFinal).toBe(true);
    expect(steps[steps.length - 1]!.atMs).toBe(3600);

    // Intervals should be strictly non-decreasing (decelerating ticks!)
    const firstInterval = steps[1]!.atMs - steps[0]!.atMs;
    const lastInterval =
      steps[steps.length - 1]!.atMs - steps[steps.length - 2]!.atMs;
    expect(lastInterval).toBeGreaterThan(firstInterval * 5);

    // Avoid immediate consecutive duplicate names when pool has multiple attendees
    for (let i = 1; i < steps.length; i++) {
      expect(steps[i]!.entry.id).not.toBe(steps[i - 1]!.entry.id);
    }

    // Never prematurely flash the winner right before the final slot
    expect(steps[steps.length - 2]!.entry.id).not.toBe(winner.id);
    expect(steps[steps.length - 3]!.entry.id).not.toBe(winner.id);
  });

  test("handles single-entry pools cleanly", () => {
    const solo = SAMPLE_ENTRIES[0]!;
    const steps = buildHypeSequence([solo], solo, { totalSteps: 10 });
    expect(steps).toHaveLength(10);
    expect(steps[steps.length - 1]!.entry.id).toBe(solo.id);
  });
});

describe("buildSlotReel & evaluateSlotReelPosition", () => {
  test("places the pre-selected winner at winnerIndex with populated buffers and no adjacent duplicates", () => {
    const winner = SAMPLE_ENTRIES[2]!;
    let seed = 99;
    const deterministicRand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed;
    };

    const reel = buildSlotReel(SAMPLE_ENTRIES, winner, {
      spinRows: 64,
      bufferBefore: 5,
      bufferAfter: 6,
      randomUint32: deterministicRand,
    });

    expect(reel.startIndex).toBe(5);
    expect(reel.winnerIndex).toBe(69);
    expect(reel.items).toHaveLength(76);
    expect(reel.items[reel.winnerIndex]!.id).toBe(winner.id);

    // Avoid consecutive duplicate names across the entire reel strip
    for (let i = 1; i < reel.items.length; i++) {
      expect(reel.items[i]!.id).not.toBe(reel.items[i - 1]!.id);
    }

    // Immediate neighbors around winnerIndex should not flash the winner prematurely
    for (let offset = -3; offset <= 3; offset++) {
      if (offset === 0) continue;
      expect(reel.items[reel.winnerIndex + offset]!.id).not.toBe(winner.id);
    }
  });

  test("handles single-entry pools without crashing", () => {
    const solo = SAMPLE_ENTRIES[0]!;
    const reel = buildSlotReel([solo], solo, { spinRows: 16 });
    expect(reel.items[reel.winnerIndex]!.id).toBe(solo.id);
    expect(reel.items.length).toBeGreaterThan(reel.winnerIndex);
  });

  test("evaluates a smooth slot motion profile from startIndex to exact winnerIndex", () => {
    const start = 5;
    const target = 83;
    expect(evaluateSlotReelPosition(0, start, target)).toBe(start);
    expect(evaluateSlotReelPosition(1, start, target)).toBe(target);

    // Mid-spin is well underway and decelerating toward target
    const atQuarter = evaluateSlotReelPosition(0.25, start, target);
    const atHalf = evaluateSlotReelPosition(0.5, start, target);
    const atThreeQuarters = evaluateSlotReelPosition(0.75, start, target);
    expect(atQuarter).toBeGreaterThan(start + 25);
    expect(atHalf).toBeGreaterThan(atQuarter);
    expect(atThreeQuarters).toBeGreaterThan(atHalf);

    // Slight mechanical overshoot just before final detent settle
    const atOvershoot = evaluateSlotReelPosition(0.95, start, target);
    expect(atOvershoot).toBeGreaterThan(target);
    expect(atOvershoot).toBeLessThan(target + 0.25);
  });
});
