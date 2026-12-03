import type { TicketTypeKey } from "./types";

export type PillPalette = {
  bg: string;
  bgHighlight: string;
  border: string;
  dot: string;
  text: string;
  glow: string;
};

/**
 * Curated dark-mode pill palettes that harmonize with SSB Admin's zinc-950 canvas
 * and rose brand accent while making the stacked pile vibrant and readable on a projector.
 */
export const PILL_PALETTES: readonly PillPalette[] = [
  {
    bg: "rgba(244, 63, 94, 0.18)",
    bgHighlight: "rgba(244, 63, 94, 0.55)",
    border: "rgba(251, 113, 133, 0.55)",
    dot: "#fb7185",
    text: "#fff1f2",
    glow: "rgba(244, 63, 94, 0.65)",
  },
  {
    bg: "rgba(245, 158, 11, 0.16)",
    bgHighlight: "rgba(245, 158, 11, 0.50)",
    border: "rgba(251, 191, 36, 0.52)",
    dot: "#fbbf24",
    text: "#fffbeb",
    glow: "rgba(245, 158, 11, 0.60)",
  },
  {
    bg: "rgba(16, 185, 129, 0.16)",
    bgHighlight: "rgba(16, 185, 129, 0.50)",
    border: "rgba(52, 211, 153, 0.50)",
    dot: "#34d399",
    text: "#ecfdf5",
    glow: "rgba(16, 185, 129, 0.60)",
  },
  {
    bg: "rgba(56, 189, 248, 0.16)",
    bgHighlight: "rgba(56, 189, 248, 0.50)",
    border: "rgba(125, 211, 252, 0.50)",
    dot: "#38bdf8",
    text: "#f0f9ff",
    glow: "rgba(56, 189, 248, 0.60)",
  },
  {
    bg: "rgba(168, 85, 247, 0.17)",
    bgHighlight: "rgba(168, 85, 247, 0.52)",
    border: "rgba(192, 132, 252, 0.52)",
    dot: "#c084fc",
    text: "#faf5ff",
    glow: "rgba(168, 85, 247, 0.62)",
  },
  {
    bg: "rgba(236, 72, 153, 0.17)",
    bgHighlight: "rgba(236, 72, 153, 0.52)",
    border: "rgba(244, 114, 182, 0.52)",
    dot: "#f472b6",
    text: "#fdf2f8",
    glow: "rgba(236, 72, 153, 0.62)",
  },
  {
    bg: "rgba(20, 184, 166, 0.16)",
    bgHighlight: "rgba(20, 184, 166, 0.50)",
    border: "rgba(45, 212, 191, 0.50)",
    dot: "#2dd4bf",
    text: "#f0fdfa",
    glow: "rgba(20, 184, 166, 0.60)",
  },
  {
    bg: "rgba(249, 115, 22, 0.16)",
    bgHighlight: "rgba(249, 115, 22, 0.50)",
    border: "rgba(251, 146, 60, 0.52)",
    dot: "#fb923c",
    text: "#fff7ed",
    glow: "rgba(249, 115, 22, 0.60)",
  },
];

export type PillBody = {
  bodyId: number;
  entryId: string;
  label: string;
  ticketType: TicketTypeKey;
  paletteIndex: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  omega: number;
  w: number;
  h: number;
  invMass: number;
  invInertia: number;
  restitution: number;
  friction: number;
  scale: number;
  opacity: number;
  highlight: number;
  isWinner: boolean;
  isNewArrival: boolean;
  retiring: boolean;
  retireScatter: boolean;
  spawnedAt: number;
};

export type SparkParticle = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  alpha: number;
  life: number;
  maxLife: number;
};

export type ConfettiParticle = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  w: number;
  h: number;
  angle: number;
  vAngle: number;
  tilt: number;
  vTilt: number;
  color: string;
  shape: "rect" | "ribbon" | "circle";
  life: number;
  maxLife: number;
};

export type PhysicsMode = "gravity" | "vortex" | "celebrate";

type Vec2 = { x: number; y: number };

type ContactPoint = {
  cx: number;
  cy: number;
  penetration: number;
  rAx: number;
  rAy: number;
  rBx: number;
  rBy: number;
  normalMass: number;
  tangentMass: number;
  restitutionBias: number;
  normalImpulseSum: number;
  tangentImpulseSum: number;
};

type ContactManifold = {
  key: string;
  bodyA: PillBody | null; // null = static wall/floor/ceiling
  bodyB: PillBody;
  nx: number; // unit normal from A -> B
  ny: number;
  tx: number; // unit tangent (-ny, nx)
  ty: number;
  friction: number;
  restitution: number;
  points: ContactPoint[];
};

type WarmImpulseCache = Map<string, Array<{ jn: number; jt: number }>>;

const GRAVITY = 1080;
const WALL_PADDING = 10;
const FLOOR_PADDING = 10;
const SUBSTEPS = 2;
const SOLVER_ITERATIONS = 12;
const POSITION_ITERATIONS = 4;
const RESTITUTION_VELOCITY_THRESHOLD = 95;
const POSITION_SLOP = 0.25;
const POSITION_PERCENT = 0.38;
const MAX_POSITION_CORRECTION = 6;
const MAX_SPEED = 1100;
const MAX_OMEGA = 5.5;
const MAX_TILT_ANGLE = 0.56; // ~32° so stacked names always stay right-side-up and legible

const CONFETTI_COLORS = [
  "#fb7185", // rose
  "#f43f5e", // crimson rose
  "#fbbf24", // gold
  "#34d399", // emerald
  "#38bdf8", // sky
  "#c084fc", // violet
  "#f472b6", // pink
  "#ffffff", // crisp white
];

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function getObbAxes(angle: number): [Vec2, Vec2] {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return [
    { x: c, y: s },
    { x: -s, y: c },
  ];
}

function getObbCorners(b: PillBody): [Vec2, Vec2, Vec2, Vec2] {
  const c = Math.cos(b.angle);
  const s = Math.sin(b.angle);
  const hw = b.w * 0.5;
  const hh = b.h * 0.5;
  const ux = c * hw;
  const uy = s * hw;
  const vx = -s * hh;
  const vy = c * hh;
  return [
    { x: b.x - ux - vx, y: b.y - uy - vy },
    { x: b.x + ux - vx, y: b.y + uy - vy },
    { x: b.x + ux + vx, y: b.y + uy + vy },
    { x: b.x - ux + vx, y: b.y - uy + vy },
  ];
}

function getAabbExtents(b: PillBody): { ex: number; ey: number } {
  const ac = Math.abs(Math.cos(b.angle));
  const as = Math.abs(Math.sin(b.angle));
  const hw = b.w * 0.5;
  const hh = b.h * 0.5;
  return {
    ex: ac * hw + as * hh,
    ey: as * hw + ac * hh,
  };
}

function clipSegmentToLine(
  vIn: [Vec2, Vec2],
  normal: Vec2,
  offset: number,
): Vec2[] {
  const out: Vec2[] = [];
  const d0 = vIn[0].x * normal.x + vIn[0].y * normal.y - offset;
  const d1 = vIn[1].x * normal.x + vIn[1].y * normal.y - offset;

  if (d0 <= 0) out.push(vIn[0]);
  if (d1 <= 0) out.push(vIn[1]);

  if (d0 * d1 < 0) {
    const t = d0 / (d0 - d1);
    out.push({
      x: vIn[0].x + t * (vIn[1].x - vIn[0].x),
      y: vIn[0].y + t * (vIn[1].y - vIn[0].y),
    });
  }
  return out;
}

function getIncidentFace(inc: PillBody, refNormal: Vec2): [Vec2, Vec2] {
  const [ix, iy] = getObbAxes(inc.angle);
  const hw = inc.w * 0.5;
  const hh = inc.h * 0.5;

  const faces: Array<{ normal: Vec2; v0: Vec2; v1: Vec2 }> = [
    {
      normal: ix,
      v0: {
        x: inc.x + ix.x * hw - iy.x * hh,
        y: inc.y + ix.y * hw - iy.y * hh,
      },
      v1: {
        x: inc.x + ix.x * hw + iy.x * hh,
        y: inc.y + ix.y * hw + iy.y * hh,
      },
    },
    {
      normal: { x: -ix.x, y: -ix.y },
      v0: {
        x: inc.x - ix.x * hw + iy.x * hh,
        y: inc.y - ix.y * hw + iy.y * hh,
      },
      v1: {
        x: inc.x - ix.x * hw - iy.x * hh,
        y: inc.y - ix.y * hw - iy.y * hh,
      },
    },
    {
      normal: iy,
      v0: {
        x: inc.x + iy.x * hh + ix.x * hw,
        y: inc.y + iy.y * hh + ix.y * hw,
      },
      v1: {
        x: inc.x + iy.x * hh - ix.x * hw,
        y: inc.y + iy.y * hh - ix.y * hw,
      },
    },
    {
      normal: { x: -iy.x, y: -iy.y },
      v0: {
        x: inc.x - iy.x * hh - ix.x * hw,
        y: inc.y - iy.y * hh - ix.y * hw,
      },
      v1: {
        x: inc.x - iy.x * hh + ix.x * hw,
        y: inc.y - iy.y * hh + ix.y * hw,
      },
    },
  ];

  let minDot = Infinity;
  let best = faces[0]!;
  for (const face of faces) {
    const d = face.normal.x * refNormal.x + face.normal.y * refNormal.y;
    if (d < minDot) {
      minDot = d;
      best = face;
    }
  }
  return [best.v0, best.v1];
}

function makeContactPoint(
  cx: number,
  cy: number,
  penetration: number,
): ContactPoint {
  return {
    cx,
    cy,
    penetration,
    rAx: 0,
    rAy: 0,
    rBx: 0,
    rBy: 0,
    normalMass: 0,
    tangentMass: 0,
    restitutionBias: 0,
    normalImpulseSum: 0,
    tangentImpulseSum: 0,
  };
}

/**
 * Exact 2D OBB-vs-OBB SAT + Sutherland-Hodgman face clipping.
 * Emits a single ContactManifold per overlapping pair (with 1 or 2 contact points)
 * so positional correction never double-pushes a flat face contact.
 */
function collideObbPair(
  a: PillBody,
  b: PillBody,
  out: ContactManifold[],
): void {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const rA = Math.hypot(a.w, a.h) * 0.5;
  const rB = Math.hypot(b.w, b.h) * 0.5;
  const rSum = rA + rB;
  if (dx * dx + dy * dy > rSum * rSum) return;

  const [ax, ay] = getObbAxes(a.angle);
  const [bx, by] = getObbAxes(b.angle);
  const ahw = a.w * 0.5;
  const ahh = a.h * 0.5;
  const bhw = b.w * 0.5;
  const bhh = b.h * 0.5;

  const axes: Array<{ axis: Vec2; isB: boolean; isYAxis: boolean }> = [
    { axis: ax, isB: false, isYAxis: false },
    { axis: ay, isB: false, isYAxis: true },
    { axis: bx, isB: true, isYAxis: false },
    { axis: by, isB: true, isYAxis: true },
  ];

  let minOverlap = Infinity;
  let minBiased = Infinity;
  let bestAxis: Vec2 = ax;
  let bestIsB = false;
  let bestIsYAxis = false;

  for (const candidate of axes) {
    const { axis, isB, isYAxis } = candidate;
    const projA =
      Math.abs(ax.x * axis.x + ax.y * axis.y) * ahw +
      Math.abs(ay.x * axis.x + ay.y * axis.y) * ahh;
    const projB =
      Math.abs(bx.x * axis.x + bx.y * axis.y) * bhw +
      Math.abs(by.x * axis.x + by.y * axis.y) * bhh;
    const dist = Math.abs(dx * axis.x + dy * axis.y);
    const overlap = projA + projB - dist;

    if (overlap <= 0) return;

    // Slight preference for body A axes to reduce flip jitter
    const biased = isB ? overlap * 1.005 : overlap;
    if (biased < minBiased) {
      minBiased = biased;
      minOverlap = overlap;
      bestAxis = axis;
      bestIsB = isB;
      bestIsYAxis = isYAxis;
    }
  }

  // Normal pointing from A -> B
  let nx = bestAxis.x;
  let ny = bestAxis.y;
  if (dx * nx + dy * ny < 0) {
    nx = -nx;
    ny = -ny;
  }

  const ref = bestIsB ? b : a;
  const inc = bestIsB ? a : b;
  const refNormal: Vec2 = bestIsB ? { x: -nx, y: -ny } : { x: nx, y: ny };

  const [rx, ry] = getObbAxes(ref.angle);
  const sideAxis = bestIsYAxis ? rx : ry;
  const sideExtent = bestIsYAxis ? ref.w * 0.5 : ref.h * 0.5;
  const frontExtent = bestIsYAxis ? ref.h * 0.5 : ref.w * 0.5;

  const incFace = getIncidentFace(inc, refNormal);

  const sideOffsetPos = ref.x * sideAxis.x + ref.y * sideAxis.y + sideExtent;
  const sideOffsetNeg = -(ref.x * sideAxis.x + ref.y * sideAxis.y) + sideExtent;

  const clip1 = clipSegmentToLine(incFace, sideAxis, sideOffsetPos);
  const clip2 =
    clip1.length >= 2
      ? clipSegmentToLine(
          [clip1[0]!, clip1[1]!],
          { x: -sideAxis.x, y: -sideAxis.y },
          sideOffsetNeg,
        )
      : clip1;

  const frontOffset = ref.x * refNormal.x + ref.y * refNormal.y + frontExtent;

  const points: ContactPoint[] = [];
  for (const pt of clip2) {
    const separation = pt.x * refNormal.x + pt.y * refNormal.y - frontOffset;
    if (separation <= 0.1) {
      const penetration = Math.min(Math.max(0, -separation), minOverlap + 0.5);
      points.push(makeContactPoint(pt.x, pt.y, penetration));
    }
  }

  if (points.length === 0 && minOverlap > 0) {
    points.push(
      makeContactPoint((a.x + b.x) * 0.5, (a.y + b.y) * 0.5, minOverlap),
    );
  }

  if (points.length > 0) {
    const idA = a.bodyId;
    const idB = b.bodyId;
    out.push({
      key: idA < idB ? `p:${idA}:${idB}` : `p:${idB}:${idA}`,
      bodyA: a,
      bodyB: b,
      nx,
      ny,
      tx: -ny,
      ty: nx,
      friction: Math.sqrt(a.friction * b.friction),
      restitution: Math.min(a.restitution, b.restitution),
      points,
    });
  }
}

function collideWithBounds(
  b: PillBody,
  width: number,
  height: number,
  includeCeiling: boolean,
  out: ContactManifold[],
): void {
  const corners = getObbCorners(b);
  const floorY = height - FLOOR_PADDING;
  const leftX = WALL_PADDING;
  const rightX = width - WALL_PADDING;
  const ceilY = WALL_PADDING;

  const floorPts: ContactPoint[] = [];
  const leftPts: ContactPoint[] = [];
  const rightPts: ContactPoint[] = [];
  const ceilPts: ContactPoint[] = [];

  for (const c of corners) {
    if (c.y >= floorY - 0.1) {
      floorPts.push(makeContactPoint(c.x, floorY, Math.max(0, c.y - floorY)));
    }
    if (c.x <= leftX + 0.1) {
      leftPts.push(makeContactPoint(leftX, c.y, Math.max(0, leftX - c.x)));
    } else if (c.x >= rightX - 0.1) {
      rightPts.push(makeContactPoint(rightX, c.y, Math.max(0, c.x - rightX)));
    }
    if (includeCeiling && c.y <= ceilY + 0.1) {
      ceilPts.push(makeContactPoint(c.x, ceilY, Math.max(0, ceilY - c.y)));
    }
  }

  if (floorPts.length > 0) {
    out.push({
      key: `f:${b.bodyId}`,
      bodyA: null,
      bodyB: b,
      nx: 0,
      ny: -1,
      tx: 1,
      ty: 0,
      friction: b.friction,
      restitution: b.restitution,
      points: floorPts,
    });
  }
  if (leftPts.length > 0) {
    out.push({
      key: `l:${b.bodyId}`,
      bodyA: null,
      bodyB: b,
      nx: 1,
      ny: 0,
      tx: 0,
      ty: 1,
      friction: b.friction * 0.65,
      restitution: b.restitution,
      points: leftPts,
    });
  }
  if (rightPts.length > 0) {
    out.push({
      key: `r:${b.bodyId}`,
      bodyA: null,
      bodyB: b,
      nx: -1,
      ny: 0,
      tx: 0,
      ty: -1,
      friction: b.friction * 0.65,
      restitution: b.restitution,
      points: rightPts,
    });
  }
  if (ceilPts.length > 0) {
    out.push({
      key: `c:${b.bodyId}`,
      bodyA: null,
      bodyB: b,
      nx: 0,
      ny: 1,
      tx: -1,
      ty: 0,
      friction: b.friction * 0.5,
      restitution: b.restitution,
      points: ceilPts,
    });
  }
}

/**
 * Precompute effective masses, one-shot restitution bias, and apply Box2D-style
 * warm-starting impulses from the previous substep so tall stacks settle instantaneously.
 */
function prepareManifold(m: ContactManifold, cache: WarmImpulseCache): void {
  const a = m.bodyA;
  const b = m.bodyB;
  const invMassA = a ? a.invMass : 0;
  const invInertiaA = a ? a.invInertia : 0;
  const invMassB = b.invMass;
  const invInertiaB = b.invInertia;
  const cached = cache.get(m.key);

  for (let i = 0; i < m.points.length; i++) {
    const pt = m.points[i]!;
    pt.rAx = a ? pt.cx - a.x : 0;
    pt.rAy = a ? pt.cy - a.y : 0;
    pt.rBx = pt.cx - b.x;
    pt.rBy = pt.cy - b.y;

    const rACrossN = pt.rAx * m.ny - pt.rAy * m.nx;
    const rBCrossN = pt.rBx * m.ny - pt.rBy * m.nx;
    const kNormal =
      invMassA +
      invMassB +
      rACrossN * rACrossN * invInertiaA +
      rBCrossN * rBCrossN * invInertiaB;
    pt.normalMass = kNormal > 1e-8 ? 1 / kNormal : 0;

    const rACrossT = pt.rAx * m.ty - pt.rAy * m.tx;
    const rBCrossT = pt.rBx * m.ty - pt.rBy * m.tx;
    const kTangent =
      invMassA +
      invMassB +
      rACrossT * rACrossT * invInertiaA +
      rBCrossT * rBCrossT * invInertiaB;
    pt.tangentMass = kTangent > 1e-8 ? 1 / kTangent : 0;

    // Evaluate approach velocity ONCE so restitution is never re-injected across iterations
    const vAx = a ? a.vx - a.omega * pt.rAy : 0;
    const vAy = a ? a.vy + a.omega * pt.rAx : 0;
    const vBx = b.vx - b.omega * pt.rBy;
    const vBy = b.vy + b.omega * pt.rBx;
    const vn = (vBx - vAx) * m.nx + (vBy - vAy) * m.ny;

    pt.restitutionBias =
      vn < -RESTITUTION_VELOCITY_THRESHOLD ? -m.restitution * vn : 0;

    // Warm-start with 85% of last substep's converged impulse when point count matches
    const prev = cached && cached.length === m.points.length ? cached[i] : undefined;
    if (prev && pt.restitutionBias === 0) {
      const warmJn = prev.jn * 0.85;
      const warmJt = prev.jt * 0.85;
      pt.normalImpulseSum = warmJn;
      pt.tangentImpulseSum = warmJt;

      const impX = warmJn * m.nx + warmJt * m.tx;
      const impY = warmJn * m.ny + warmJt * m.ty;
      if (a) {
        a.vx -= impX * invMassA;
        a.vy -= impY * invMassA;
        a.omega -= (pt.rAx * impY - pt.rAy * impX) * invInertiaA;
      }
      b.vx += impX * invMassB;
      b.vy += impY * invMassB;
      b.omega += (pt.rBx * impY - pt.rBy * impX) * invInertiaB;
    } else {
      pt.normalImpulseSum = 0;
      pt.tangentImpulseSum = 0;
    }
  }
}

/**
 * Box2D-style Sequential Impulse velocity step with accumulated impulse clamping.
 * Eliminates multi-contact overshoot and bouncing jitter in deep stacks.
 */
function solveManifoldVelocity(m: ContactManifold): void {
  const a = m.bodyA;
  const b = m.bodyB;
  const invMassA = a ? a.invMass : 0;
  const invInertiaA = a ? a.invInertia : 0;
  const invMassB = b.invMass;
  const invInertiaB = b.invInertia;

  for (const pt of m.points) {
    // 1. Tangent (Coulomb friction) impulse with clamped accumulation
    const vAx1 = a ? a.vx - a.omega * pt.rAy : 0;
    const vAy1 = a ? a.vy + a.omega * pt.rAx : 0;
    const vBx1 = b.vx - b.omega * pt.rBy;
    const vBy1 = b.vy + b.omega * pt.rBx;
    const vt = (vBx1 - vAx1) * m.tx + (vBy1 - vAy1) * m.ty;

    const deltaJt = -vt * pt.tangentMass;
    const maxFriction = m.friction * pt.normalImpulseSum;
    const oldTangent = pt.tangentImpulseSum;
    const newTangent = clamp(oldTangent + deltaJt, -maxFriction, maxFriction);
    const applyJt = newTangent - oldTangent;
    pt.tangentImpulseSum = newTangent;

    if (applyJt !== 0) {
      const fImpX = applyJt * m.tx;
      const fImpY = applyJt * m.ty;
      if (a) {
        a.vx -= fImpX * invMassA;
        a.vy -= fImpY * invMassA;
        a.omega -= (pt.rAx * fImpY - pt.rAy * fImpX) * invInertiaA;
      }
      b.vx += fImpX * invMassB;
      b.vy += fImpY * invMassB;
      b.omega += (pt.rBx * fImpY - pt.rBy * fImpX) * invInertiaB;
    }

    // 2. Normal impulse with accumulated non-negative clamping
    const vAx2 = a ? a.vx - a.omega * pt.rAy : 0;
    const vAy2 = a ? a.vy + a.omega * pt.rAx : 0;
    const vBx2 = b.vx - b.omega * pt.rBy;
    const vBy2 = b.vy + b.omega * pt.rBx;
    const vn = (vBx2 - vAx2) * m.nx + (vBy2 - vAy2) * m.ny;

    const deltaJn = (-vn + pt.restitutionBias) * pt.normalMass;
    const oldNormal = pt.normalImpulseSum;
    const newNormal = Math.max(0, oldNormal + deltaJn);
    const applyJn = newNormal - oldNormal;
    pt.normalImpulseSum = newNormal;

    if (applyJn !== 0) {
      const impX = applyJn * m.nx;
      const impY = applyJn * m.ny;
      if (a) {
        a.vx -= impX * invMassA;
        a.vy -= impY * invMassA;
        a.omega -= (pt.rAx * impY - pt.rAy * impX) * invInertiaA;
      }
      b.vx += impX * invMassB;
      b.vy += impY * invMassB;
      b.omega += (pt.rBx * impY - pt.rBy * impX) * invInertiaB;
    }
  }
}

/**
 * Apply ONE positional correction per manifold using the deepest penetration
 * among its contact points so flat 2-corner contacts never double-push (>100%).
 */
function resolveManifoldPosition(m: ContactManifold): void {
  let maxPen = 0;
  for (const pt of m.points) {
    if (pt.penetration > maxPen) {
      maxPen = pt.penetration;
    }
  }

  const depth = Math.max(0, maxPen - POSITION_SLOP);
  if (depth <= 0) return;

  const a = m.bodyA;
  const b = m.bodyB;
  const invMassA = a ? a.invMass : 0;
  const invMassB = b.invMass;
  const invSum = invMassA + invMassB;
  if (invSum <= 1e-8) return;

  const clampedDepth = Math.min(depth * POSITION_PERCENT, MAX_POSITION_CORRECTION);
  const corr = clampedDepth / invSum;
  const cx = corr * m.nx;
  const cy = corr * m.ny;

  if (a) {
    a.x -= cx * invMassA;
    a.y -= cy * invMassA;
  }
  b.x += cx * invMassB;
  b.y += cy * invMassB;
}

export class RafflePhysicsWorld {
  width: number;
  height: number;
  bodies: PillBody[] = [];
  sparks: SparkParticle[] = [];
  confetti: ConfettiParticle[] = [];
  mode: PhysicsMode = "gravity";
  stageMode = false;
  time = 0;

  private nextBodyId = 1;
  private draggedBodyId: number | null = null;
  private dragTarget: Vec2 | null = null;
  private warmCache: WarmImpulseCache = new Map();

  constructor(width: number, height: number) {
    this.width = Math.max(320, width);
    this.height = Math.max(240, height);
  }

  setStageMode(enabled: boolean): void {
    this.stageMode = enabled;
  }

  resize(width: number, height: number): void {
    const nextW = Math.max(320, width);
    const nextH = Math.max(240, height);
    const scaleX = nextW / this.width;
    const oldHeight = this.height;
    this.width = nextW;
    this.height = nextH;

    for (const b of this.bodies) {
      const { ex, ey } = getAabbExtents(b);
      b.x = clamp(
        b.x * scaleX,
        WALL_PADDING + ex,
        Math.max(WALL_PADDING + ex, this.width - WALL_PADDING - ex),
      );
      if (oldHeight > 0) {
        const distFromFloor = oldHeight - b.y;
        b.y = clamp(
          this.height - distFromFloor,
          -b.h,
          this.height - FLOOR_PADDING - ey,
        );
      }
    }

    // Gently relax any overlaps created by horizontal compression on resize
    this.relaxPositions(3);
  }

  /**
   * Compute a generous body cap based on stage area so the stacked pile
   * naturally fills 50%+ of the screen (especially dramatic in Stage Mode).
   */
  getMaxBodies(): number {
    const area = this.width * this.height;
    const avgPillArea = this.stageMode ? 10500 : 6200;
    const fillRatio = this.stageMode ? 0.62 : 0.56;
    const target = Math.floor((area * fillRatio) / avgPillArea);
    return clamp(target, 24, this.stageMode ? 115 : 85);
  }

  /**
   * Pick a sky-drop X coordinate that avoids immediately overlapping any pill
   * still near the top of the arena.
   */
  private findOpenSpawnX(w: number, spawnY: number): number {
    const margin = WALL_PADDING + w * 0.55;
    const minX = Math.min(margin, this.width * 0.5);
    const maxX = Math.max(this.width - margin, this.width * 0.5);
    if (maxX <= minX) return this.width * 0.5;

    let bestX = minX + Math.random() * (maxX - minX);
    let bestClearance = -Infinity;

    for (let attempt = 0; attempt < 6; attempt++) {
      const candidateX = minX + Math.random() * (maxX - minX);
      let minClearance = Infinity;
      for (const b of this.bodies) {
        if (b.retiring) continue;
        if (b.y > spawnY + 120) continue;
        const dx = Math.abs(b.x - candidateX) - (b.w + w) * 0.5;
        const dy = Math.abs(b.y - spawnY) - (b.h + 44) * 0.5;
        const clearance = Math.max(dx, dy);
        if (clearance < minClearance) {
          minClearance = clearance;
        }
      }
      if (minClearance >= 8) {
        return candidateX;
      }
      if (minClearance > bestClearance) {
        bestClearance = minClearance;
        bestX = candidateX;
      }
    }

    return bestX;
  }

  spawnPill(opts: {
    entryId: string;
    label: string;
    ticketType: TicketTypeKey;
    width: number;
    height: number;
    paletteIndex?: number;
    x?: number;
    y?: number;
    isNewArrival?: boolean;
  }): PillBody {
    const maxWidth = this.stageMode
      ? Math.min(360, this.width * 0.38)
      : Math.min(280, this.width * 0.42);
    const w = clamp(opts.width, 84, maxWidth);
    const h = clamp(opts.height, 34, 62);
    const margin = WALL_PADDING + w * 0.55;
    const minX = Math.min(margin, this.width * 0.5);
    const maxX = Math.max(this.width - margin, this.width * 0.5);

    const y = opts.y ?? -h * 0.9 - Math.random() * 28;
    const x =
      opts.x != null
        ? clamp(opts.x, minX, maxX)
        : this.findOpenSpawnX(w, y);

    const mass = (w * h) / 1000;
    const inertia = (mass * (w * w + h * h)) / 10;
    const paletteIndex =
      opts.paletteIndex ??
      Math.abs(hashString(opts.entryId)) % PILL_PALETTES.length;

    const body: PillBody = {
      bodyId: this.nextBodyId++,
      entryId: opts.entryId,
      label: opts.label,
      ticketType: opts.ticketType,
      paletteIndex,
      x,
      y,
      vx: (Math.random() - 0.5) * 60,
      vy: 50 + Math.random() * 60,
      angle: (Math.random() - 0.5) * 0.24,
      omega: (Math.random() - 0.5) * 0.9,
      w,
      h,
      invMass: 1 / mass,
      invInertia: 1 / inertia,
      restitution: 0.16,
      friction: 0.62,
      scale: 0.92,
      opacity: 1,
      highlight: opts.isNewArrival ? 1 : 0,
      isWinner: false,
      isNewArrival: Boolean(opts.isNewArrival),
      retiring: false,
      retireScatter: false,
      spawnedAt: this.time,
    };

    this.bodies.push(body);

    if (opts.isNewArrival) {
      this.emitSparks(
        x,
        Math.max(18, y + h),
        PILL_PALETTES[paletteIndex]!.dot,
        12,
      );
    }

    // Recycle oldest settled pill when the pit reaches capacity so new names keep raining
    const activeCount = this.bodies.filter((b) => !b.retiring).length;
    const maxBodies = this.getMaxBodies();
    if (activeCount > maxBodies) {
      this.retireOldestBody();
    }

    return body;
  }

  private retireOldestBody(): void {
    let candidate: PillBody | null = null;
    for (const b of this.bodies) {
      if (b.retiring || b.isWinner || b.bodyId === this.draggedBodyId) continue;
      if (!candidate || b.spawnedAt < candidate.spawnedAt) {
        candidate = b;
      }
    }
    if (candidate) {
      candidate.retiring = true;
      candidate.retireScatter = false;
    }
  }

  clearBodies(): void {
    this.bodies = [];
    this.draggedBodyId = null;
    this.dragTarget = null;
    this.warmCache.clear();
  }

  /**
   * Gracefully scatter and fade all pills out (used on winner reveal so the
   * celebration overlay stays crisp with zero cluttered pills behind it).
   */
  retireAllBodies(): void {
    this.draggedBodyId = null;
    this.dragTarget = null;
    for (const b of this.bodies) {
      b.retiring = true;
      b.retireScatter = true;
    }
  }

  /**
   * Toss every pill in the pit upward with playful spin!
   */
  shakePile(strength = 1): void {
    for (const b of this.bodies) {
      if (b.retiring) continue;
      b.vx += (Math.random() - 0.5) * 380 * strength;
      b.vy -= (440 + Math.random() * 320) * strength;
      b.omega += (Math.random() - 0.5) * 5 * strength;
    }
  }

  /**
   * Shockwave impulse radiating from a point (fun when clicking empty stage or on reveal!).
   */
  radialImpulse(cx: number, cy: number, radius: number, power: number): void {
    for (const b of this.bodies) {
      if (b.retiring) continue;
      const dx = b.x - cx;
      const dy = b.y - cy;
      const dist = Math.hypot(dx, dy);
      if (dist > radius) continue;
      const factor = 1 - dist / radius;
      const nx = dist > 1 ? dx / dist : Math.random() - 0.5;
      const ny = dist > 1 ? dy / dist : -1;
      b.vx += nx * power * factor;
      b.vy += (ny - 0.35) * power * factor;
      b.omega += (Math.random() - 0.5) * 5 * factor;
    }
  }

  highlightEntry(entryId: string): void {
    for (const b of this.bodies) {
      if (b.entryId === entryId) {
        b.highlight = 1;
        this.emitSparks(b.x, b.y, PILL_PALETTES[b.paletteIndex]!.dot, 6);
      }
    }
  }

  markWinner(entryId: string): void {
    for (const b of this.bodies) {
      b.isWinner = b.entryId === entryId;
      if (b.isWinner) {
        b.highlight = 1;
      }
    }
  }

  clearWinnerHighlight(): void {
    for (const b of this.bodies) {
      b.isWinner = false;
    }
  }

  emitSparks(x: number, y: number, color: string, count = 10): void {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const speed = 70 + Math.random() * 190;
      const maxLife = 0.45 + Math.random() * 0.4;
      this.sparks.push({
        x,
        y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed - 40,
        size: 2 + Math.random() * 3,
        color,
        alpha: 1,
        life: 0,
        maxLife,
      });
    }
  }

  launchConfettiBurst(waves = 1): void {
    const countPerCorner = 42 * waves;
    for (let i = 0; i < countPerCorner; i++) {
      const angle = -Math.PI * 0.44 + (Math.random() - 0.5) * 0.65;
      const speed = 520 + Math.random() * 580;
      this.confetti.push(
        this.createConfetti(
          this.width * 0.08,
          this.height * 0.88,
          Math.cos(angle) * speed,
          Math.sin(angle) * speed,
        ),
      );
    }
    for (let i = 0; i < countPerCorner; i++) {
      const angle = -Math.PI * 0.56 + (Math.random() - 0.5) * 0.65;
      const speed = 520 + Math.random() * 580;
      this.confetti.push(
        this.createConfetti(
          this.width * 0.92,
          this.height * 0.88,
          Math.cos(angle) * speed,
          Math.sin(angle) * speed,
        ),
      );
    }
    for (let i = 0; i < 36 * waves; i++) {
      this.confetti.push(
        this.createConfetti(
          this.width * (0.15 + Math.random() * 0.7),
          -15 - Math.random() * 60,
          (Math.random() - 0.5) * 180,
          80 + Math.random() * 200,
        ),
      );
    }
  }

  private createConfetti(
    x: number,
    y: number,
    vx: number,
    vy: number,
  ): ConfettiParticle {
    const shapes: ConfettiParticle["shape"][] = ["rect", "ribbon", "circle"];
    const shape = shapes[Math.floor(Math.random() * shapes.length)]!;
    return {
      x,
      y,
      vx,
      vy,
      w: shape === "ribbon" ? 4 + Math.random() * 3 : 7 + Math.random() * 6,
      h: shape === "ribbon" ? 14 + Math.random() * 10 : 5 + Math.random() * 5,
      angle: Math.random() * Math.PI * 2,
      vAngle: (Math.random() - 0.5) * 11,
      tilt: Math.random() * Math.PI * 2,
      vTilt: 4 + Math.random() * 9,
      color:
        CONFETTI_COLORS[Math.floor(Math.random() * CONFETTI_COLORS.length)]!,
      shape,
      life: 0,
      maxLife: 3.4 + Math.random() * 2.2,
    };
  }

  // ── Pointer interactivity (grab & fling pills!) ────────────────────────

  pointerDown(x: number, y: number): boolean {
    for (let i = this.bodies.length - 1; i >= 0; i--) {
      const b = this.bodies[i]!;
      if (b.retiring) continue;
      const dx = x - b.x;
      const dy = y - b.y;
      const c = Math.cos(-b.angle);
      const s = Math.sin(-b.angle);
      const lx = dx * c - dy * s;
      const ly = dx * s + dy * c;
      if (Math.abs(lx) <= b.w * 0.52 && Math.abs(ly) <= b.h * 0.58) {
        this.draggedBodyId = b.bodyId;
        this.dragTarget = { x, y };
        b.highlight = 0.85;
        return true;
      }
    }
    this.radialImpulse(x, y, 220, 460);
    this.emitSparks(x, y, "#fb7185", 8);
    return false;
  }

  pointerMove(x: number, y: number): void {
    if (this.draggedBodyId !== null) {
      this.dragTarget = { x, y };
    }
  }

  pointerUp(): void {
    this.draggedBodyId = null;
    this.dragTarget = null;
  }

  /**
   * Collect all active collision manifolds using fast AABB broadphase culling.
   */
  private detectManifolds(active: PillBody[]): ContactManifold[] {
    const manifolds: ContactManifold[] = [];
    const includeCeiling = this.mode === "vortex";
    const n = active.length;

    // Precompute AABBs for fast broadphase rejection (handles 100+ pills easily)
    const minX = new Float64Array(n);
    const maxX = new Float64Array(n);
    const minY = new Float64Array(n);
    const maxY = new Float64Array(n);

    for (let i = 0; i < n; i++) {
      const b = active[i]!;
      const { ex, ey } = getAabbExtents(b);
      minX[i] = b.x - ex;
      maxX[i] = b.x + ex;
      minY[i] = b.y - ey;
      maxY[i] = b.y + ey;
      collideWithBounds(b, this.width, this.height, includeCeiling, manifolds);
    }

    if (this.mode !== "vortex") {
      for (let i = 0; i < n; i++) {
        const a = active[i]!;
        const aMinX = minX[i]!;
        const aMaxX = maxX[i]!;
        const aMinY = minY[i]!;
        const aMaxY = maxY[i]!;
        for (let j = i + 1; j < n; j++) {
          if (
            aMaxX < minX[j]! ||
            aMinX > maxX[j]! ||
            aMaxY < minY[j]! ||
            aMinY > maxY[j]!
          ) {
            continue;
          }
          collideObbPair(a, active[j]!, manifolds);
        }
      }
    }

    return manifolds;
  }

  /**
   * Hard boundary clamp so no pill corner can ever escape the arena walls or floor.
   */
  private clampBodiesToBounds(active: PillBody[]): void {
    const floorY = this.height - FLOOR_PADDING;
    const leftX = WALL_PADDING;
    const rightX = this.width - WALL_PADDING;
    const ceilY = WALL_PADDING;
    const includeCeiling = this.mode === "vortex";

    for (const b of active) {
      const { ex, ey } = getAabbExtents(b);
      if (b.x - ex < leftX) {
        b.x = leftX + ex;
        if (b.vx < 0) b.vx = 0;
      } else if (b.x + ex > rightX) {
        b.x = rightX - ex;
        if (b.vx > 0) b.vx = 0;
      }
      if (b.y + ey > floorY) {
        b.y = floorY - ey;
        if (b.vy > 0) b.vy = 0;
      }
      if (includeCeiling && b.y - ey < ceilY) {
        b.y = ceilY + ey;
        if (b.vy < 0) b.vy = 0;
      }
    }
  }

  private relaxPositions(iterations: number): void {
    const active = this.bodies.filter((b) => !b.retiring);
    if (active.length === 0) return;

    for (let iter = 0; iter < iterations; iter++) {
      const manifolds = this.detectManifolds(active);
      for (let i = 0; i < manifolds.length; i++) {
        resolveManifoldPosition(manifolds[i]!);
      }
    }
    this.clampBodiesToBounds(active);
  }

  /**
   * Advance the simulation by one fixed step `dt` (seconds, typically 1/60).
   */
  step(dt: number): void {
    const safeDt = clamp(dt, 1 / 240, 1 / 30);
    this.time += safeDt;

    const subDt = safeDt / SUBSTEPS;
    for (let s = 0; s < SUBSTEPS; s++) {
      this.stepSubstep(subDt);
    }

    for (const s of this.sparks) {
      s.life += safeDt;
      s.vy += 320 * safeDt;
      s.x += s.vx * safeDt;
      s.y += s.vy * safeDt;
      s.vx *= 0.96;
      s.alpha = Math.max(0, 1 - s.life / s.maxLife);
    }
    if (this.sparks.length > 0) {
      this.sparks = this.sparks.filter((s) => s.life < s.maxLife);
    }

    for (const p of this.confetti) {
      p.life += safeDt;
      p.vy += 390 * safeDt;
      p.vx *= 0.985;
      p.vy *= 0.99;
      p.vx += Math.sin(p.tilt) * 18 * safeDt;
      p.x += p.vx * safeDt;
      p.y += p.vy * safeDt;
      p.angle += p.vAngle * safeDt;
      p.tilt += p.vTilt * safeDt;
    }
    if (this.confetti.length > 0) {
      this.confetti = this.confetti.filter(
        (p) => p.life < p.maxLife && p.y < this.height + 60,
      );
    }
  }

  private stepSubstep(subDt: number): void {
    const cx = this.width * 0.5;
    const cy = this.height * 0.5;
    const orbitRadius = Math.min(this.width, this.height) * 0.4;

    // 1. Apply forces to velocities ONLY (integrate positions AFTER velocity solver)
    for (const b of this.bodies) {
      b.scale += (1 - b.scale) * Math.min(1, subDt * 16);
      if (!b.isWinner) {
        b.highlight = Math.max(0, b.highlight - subDt * 1.9);
      }

      if (b.retiring) {
        b.opacity -= subDt * 3.4;
        b.scale = Math.max(0.45, b.scale - subDt * 0.75);
        if (b.retireScatter) {
          b.x += b.vx * subDt;
          b.y += b.vy * subDt;
          b.vy += GRAVITY * 0.25 * subDt;
        } else {
          // Capacity-recycled pills gently dissolve in place without clipping through the floor
          b.vx *= 0.85;
          b.vy *= 0.85;
          b.x += b.vx * subDt;
          b.y += b.vy * subDt;
        }
        continue;
      }

      if (this.draggedBodyId === b.bodyId && this.dragTarget) {
        const dx = this.dragTarget.x - b.x;
        const dy = this.dragTarget.y - b.y;
        b.vx = clamp(dx * 15, -MAX_SPEED, MAX_SPEED);
        b.vy = clamp(dy * 15, -MAX_SPEED, MAX_SPEED);
        b.omega *= 0.82;
      } else if (this.mode === "vortex") {
        // Wide swirling ring around the outer perimeter while the slot machine runs center stage
        const dx = b.x - cx;
        const dy = b.y - cy;
        const dist = Math.max(12, Math.hypot(dx, dy));
        const nx = dx / dist;
        const ny = dy / dist;
        const radialError = orbitRadius - dist;
        const tangentX = -ny;
        const tangentY = nx;

        const swirlStrength = 720;
        const springStrength = 6.0;

        b.vx +=
          (tangentX * swirlStrength + nx * radialError * springStrength) * subDt;
        b.vy +=
          (tangentY * swirlStrength + ny * radialError * springStrength) * subDt;
        b.vx *= 0.98;
        b.vy *= 0.98;
        b.omega += (-b.angle * 3.5 - b.omega * 2.8) * subDt;
      } else {
        b.vy += GRAVITY * subDt;
        b.vx *= 0.996;
        b.vy *= 0.999;
        b.omega *= 0.94;

        // Smooth self-righting spring so pills stay legible without sudden teleport snaps
        if (Math.abs(b.angle) > MAX_TILT_ANGLE * 0.6) {
          b.omega -= b.angle * 5.5 * subDt;
        }
      }

      b.vx = clamp(b.vx, -MAX_SPEED, MAX_SPEED);
      b.vy = clamp(b.vy, -MAX_SPEED, MAX_SPEED);
      b.omega = clamp(b.omega, -MAX_OMEGA, MAX_OMEGA);
    }

    // Prune fully faded retired bodies
    if (this.bodies.some((b) => b.retiring && b.opacity <= 0.02)) {
      this.bodies = this.bodies.filter(
        (b) => !(b.retiring && b.opacity <= 0.02),
      );
    }

    const active = this.bodies.filter((b) => !b.retiring);
    if (active.length === 0) return;

    // 2. Detect contact manifolds, sort bottom-to-top (floor first), & warm-start SI solver
    const manifolds = this.detectManifolds(active);
    manifolds.sort((m1, m2) => {
      const y1 = m1.bodyA ? Math.max(m1.bodyA.y, m1.bodyB.y) : m1.bodyB.y + 1000;
      const y2 = m2.bodyA ? Math.max(m2.bodyA.y, m2.bodyB.y) : m2.bodyB.y + 1000;
      return y2 - y1;
    });

    for (let i = 0; i < manifolds.length; i++) {
      prepareManifold(manifolds[i]!, this.warmCache);
    }
    for (let iter = 0; iter < SOLVER_ITERATIONS; iter++) {
      for (let i = 0; i < manifolds.length; i++) {
        solveManifoldVelocity(manifolds[i]!);
      }
    }

    // Store converged impulses for next substep's warm-starting
    const nextCache: WarmImpulseCache = new Map();
    for (let i = 0; i < manifolds.length; i++) {
      const m = manifolds[i]!;
      nextCache.set(
        m.key,
        m.points.map((pt) => ({
          jn: pt.normalImpulseSum,
          jt: pt.tangentImpulseSum,
        })),
      );
    }
    this.warmCache = nextCache;

    // 3. Integrate positions & angles from the resolved, collision-free velocities
    for (const b of active) {
      b.x += b.vx * subDt;
      b.y += b.vy * subDt;
      b.angle += b.omega * subDt;

      // Soft tilt ceiling: zero outward omega instead of bouncing back into neighbors
      if (b.angle > MAX_TILT_ANGLE) {
        b.angle = MAX_TILT_ANGLE;
        if (b.omega > 0) b.omega = 0;
      } else if (b.angle < -MAX_TILT_ANGLE) {
        b.angle = -MAX_TILT_ANGLE;
        if (b.omega < 0) b.omega = 0;
      }
    }

    // 4. Non-overcorrecting positional stabilization (one push per manifold per pass)
    this.relaxPositions(POSITION_ITERATIONS);

    // 5. Calm resting-stack sleep damping (evaluated AFTER collision impulses zero gravity)
    if (this.mode !== "vortex") {
      for (const b of active) {
        if (b.bodyId === this.draggedBodyId) continue;
        const speedSq = b.vx * b.vx + b.vy * b.vy;
        if (speedSq < 36 && Math.abs(b.omega) < 0.18) {
          b.vx *= 0.6;
          b.vy *= 0.6;
          b.omega *= 0.55;
          if (speedSq < 4 && Math.abs(b.omega) < 0.04) {
            b.vx = 0;
            b.vy = 0;
            b.omega = 0;
          }
        }
      }
    }
  }
}

function hashString(input: string): number {
  let hash = 0;
  for (let i = 0; i < input.length; i++) {
    hash = (hash * 31 + input.charCodeAt(i)) | 0;
  }
  return hash;
}
