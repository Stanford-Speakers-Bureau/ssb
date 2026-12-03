import { describe, expect, test } from "bun:test";
import { RafflePhysicsWorld } from "../physics";

describe("RafflePhysicsWorld", () => {
  test("drops a pill under gravity and stops it cleanly on the floor", () => {
    const world = new RafflePhysicsWorld(800, 500);
    const pill = world.spawnPill({
      entryId: "e-1",
      label: "Ada Lovelace",
      ticketType: "STANDARD",
      width: 140,
      height: 40,
      x: 400,
      y: 60,
    });
    pill.angle = 0;
    pill.omega = 0;
    pill.vx = 0;

    for (let i = 0; i < 180; i++) {
      world.step(1 / 60);
    }

    // Floor is at height - 10 = 490; pill half-height = 20 -> resting center ~470
    expect(pill.y).toBeGreaterThan(455);
    expect(pill.y).toBeLessThanOrEqual(472);
    expect(Math.abs(pill.vy)).toBeLessThan(15);
  });

  test("stacks a second pill on top of a resting pill without passing through", () => {
    const world = new RafflePhysicsWorld(800, 500);
    const bottom = world.spawnPill({
      entryId: "e-bottom",
      label: "Bottom Pill",
      ticketType: "STANDARD",
      width: 150,
      height: 40,
      x: 400,
      y: 450,
    });
    bottom.angle = 0;
    bottom.omega = 0;
    bottom.vx = 0;
    bottom.vy = 0;

    const top = world.spawnPill({
      entryId: "e-top",
      label: "Top Pill",
      ticketType: "VIP",
      width: 150,
      height: 40,
      x: 400,
      y: 260,
    });
    top.angle = 0;
    top.omega = 0;
    top.vx = 0;
    top.vy = 0;

    for (let i = 0; i < 200; i++) {
      world.step(1 / 60);
    }

    // Top pill should rest clearly above the bottom pill (~40px vertical separation)
    expect(bottom.y - top.y).toBeGreaterThan(34);
    expect(top.y).toBeLessThan(bottom.y);
    expect(bottom.y).toBeLessThanOrEqual(472);
  });

  test("keeps pills contained within left and right arena walls", () => {
    const world = new RafflePhysicsWorld(600, 400);
    const pill = world.spawnPill({
      entryId: "e-wall",
      label: "Fast Pill",
      ticketType: "STANDARD",
      width: 120,
      height: 40,
      x: 300,
      y: 200,
    });
    pill.vx = 1200;
    pill.angle = 0;

    for (let i = 0; i < 90; i++) {
      world.step(1 / 60);
    }

    expect(pill.x).toBeGreaterThanOrEqual(10);
    expect(pill.x).toBeLessThanOrEqual(590);
  });

  test("shakePile imparts upward velocity and vortex mode lifts pills off the floor", () => {
    const world = new RafflePhysicsWorld(800, 500);
    const pill = world.spawnPill({
      entryId: "e-shake",
      label: "Grace Hopper",
      ticketType: "STANDARD",
      width: 140,
      height: 40,
      x: 400,
      y: 465,
    });
    pill.vy = 0;

    world.shakePile(1);
    expect(pill.vy).toBeLessThan(-300);

    // Switch to vortex mode and ensure pills stay airborne & swirling
    world.mode = "vortex";
    for (let i = 0; i < 60; i++) {
      world.step(1 / 60);
    }
    expect(pill.y).toBeLessThan(465);
  });

  test("retires oldest pills once arena reaches capacity and launches confetti cleanly", () => {
    const world = new RafflePhysicsWorld(600, 400);
    const cap = world.getMaxBodies();

    for (let i = 0; i < cap + 5; i++) {
      world.spawnPill({
        entryId: `e-${i}`,
        label: `Person ${i}`,
        ticketType: "STANDARD",
        width: 110,
        height: 38,
      });
    }

    expect(world.bodies.some((b) => b.retiring)).toBe(true);

    // Step enough time for retiring pills to fade and get pruned
    for (let i = 0; i < 60; i++) {
      world.step(1 / 60);
    }
    expect(world.bodies.length).toBeLessThanOrEqual(cap);

    // Launch confetti and verify particles simulate
    world.launchConfettiBurst(1);
    expect(world.confetti.length).toBeGreaterThan(50);
    world.step(1 / 60);
    expect(world.confetti[0]!.life).toBeGreaterThan(0);

    // retireAllBodies smoothly clears every pill out for winner reveal
    world.retireAllBodies();
    for (let i = 0; i < 40; i++) {
      world.step(1 / 60);
    }
    expect(world.bodies.length).toBe(0);
  });

  test("keeps pills right-side-up and legible even after shaking the pile", () => {
    const world = new RafflePhysicsWorld(600, 480);
    for (let i = 0; i < 12; i++) {
      world.spawnPill({
        entryId: `tilt-${i}`,
        label: `Guest ${i}`,
        ticketType: "STANDARD",
        width: 120,
        height: 40,
      });
    }
    world.shakePile(1.5);
    for (let i = 0; i < 120; i++) {
      world.step(1 / 60);
      for (const b of world.bodies) {
        expect(Math.abs(b.angle)).toBeLessThanOrEqual(0.63);
      }
    }
  });

  test("settles a deep multi-pill pile with zero NaNs, zero wall escapes, and calm resting velocity", () => {
    const world = new RafflePhysicsWorld(900, 620);
    for (let i = 0; i < 45; i++) {
      world.spawnPill({
        entryId: `pile-${i}`,
        label: `Attendee ${i}`,
        ticketType: i % 5 === 0 ? "VIP" : "STANDARD",
        width: 115 + (i % 4) * 18,
        height: 42,
        y: -48 - Math.floor(i / 4) * 60,
      });
    }

    // Simulate 5 seconds so the entire pile falls, collides, and settles
    for (let i = 0; i < 300; i++) {
      world.step(1 / 60);
    }

    for (const b of world.bodies) {
      expect(Number.isFinite(b.x)).toBe(true);
      expect(Number.isFinite(b.y)).toBe(true);
      expect(Number.isFinite(b.vx)).toBe(true);
      expect(Number.isFinite(b.vy)).toBe(true);
      expect(Number.isFinite(b.angle)).toBe(true);
      expect(b.x).toBeGreaterThanOrEqual(10);
      expect(b.x).toBeLessThanOrEqual(890);
      expect(b.y).toBeLessThanOrEqual(610);
    }

    // Measure jitter over another 30 frames: average speed of settled stack should stay very low
    for (let i = 0; i < 30; i++) {
      world.step(1 / 60);
    }
    const active = world.bodies.filter((b) => !b.retiring);
    const avgSpeed =
      active.reduce((sum, b) => sum + Math.hypot(b.vx, b.vy), 0) /
      Math.max(1, active.length);
    expect(avgSpeed).toBeLessThan(25);
  });

  test("scales capacity in stage mode so pills fill 50%+ of a large screen and resize cleanly", () => {
    const world = new RafflePhysicsWorld(1920, 1080);
    world.setStageMode(true);
    const cap = world.getMaxBodies();
    // 1920x1080 = 2,073,600 px^2; with ~10,500 px^2 stage pills, 50%+ fill needs >= 95 pills
    expect(cap).toBeGreaterThanOrEqual(95);

    for (let i = 0; i < 40; i++) {
      world.spawnPill({
        entryId: `stage-${i}`,
        label: `Stage Guest ${i}`,
        ticketType: "STANDARD",
        width: 190,
        height: 52,
      });
    }
    for (let i = 0; i < 120; i++) {
      world.step(1 / 60);
    }

    // Shrink viewport dramatically and confirm every pill remains cleanly inside bounds
    world.setStageMode(false);
    world.resize(720, 560);
    for (const b of world.bodies) {
      expect(b.x).toBeGreaterThanOrEqual(10);
      expect(b.x).toBeLessThanOrEqual(710);
      expect(b.y).toBeLessThanOrEqual(550);
    }
  });
});
