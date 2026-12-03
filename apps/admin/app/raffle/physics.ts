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

type Contact = {
  bodyA: PillBody | null; // null = static wall/floor
  bodyB: PillBody;
  nx: number; // unit normal from A -> B
  ny: number;
  cx: number;
  cy: number;
  penetration: number;
};

const GRAVITY = 1120;
const WALL_PADDING = 10;
const FLOOR_PADDING = 10;
const SUBSTEPS = 2;
const SOLVER_ITERATIONS = 10;
const POSITION_ITERATIONS = 3;
const RESTITUTION_VELOCITY_THRESHOLD = 75;
const POSITION_SLOP = 0.15;
const POSITION_PERCENT = 0.65;
const MAX_SPEED = 1150;
const MAX_OMEGA = 6;
const MAX_TILT_ANGLE = 0.62; // ~35.5° so stacked names always stay right-side-up and legible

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

  // Test the 4 outward face normals of the incident box to find the one most
  // anti-parallel to refNormal (minimum dot product).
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

/**
 * Exact 2D OBB-vs-OBB SAT + Sutherland-Hodgman face clipping.
 * Returns 0, 1, or 2 contact points with consistent normal from A -> B.
 */
function collideObbPair(a: PillBody, b: PillBody, out: Contact[]): void {
  // Fast bounding-circle rejection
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

  // Reference body owns the separating axis; incident body gets clipped
  const ref = bestIsB ? b : a;
  const inc = bestIsB ? a : b;
  const refNormal: Vec2 = bestIsB ? { x: -nx, y: -ny } : { x: nx, y: ny };

  const [rx, ry] = getObbAxes(ref.angle);
  const sideAxis = bestIsYAxis ? rx : ry;
  const sideExtent = bestIsYAxis ? ref.w * 0.5 : ref.h * 0.5;
  const frontExtent = bestIsYAxis ? ref.h * 0.5 : ref.w * 0.5;

  const incFace = getIncidentFace(inc, refNormal);

  const sideOffsetPos =
    ref.x * sideAxis.x + ref.y * sideAxis.y + sideExtent;
  const sideOffsetNeg =
    -(ref.x * sideAxis.x + ref.y * sideAxis.y) + sideExtent;

  const clip1 = clipSegmentToLine(incFace, sideAxis, sideOffsetPos);
  const clip2 =
    clip1.length >= 2
      ? clipSegmentToLine(
          [clip1[0]!, clip1[1]!],
          { x: -sideAxis.x, y: -sideAxis.y },
          sideOffsetNeg,
        )
      : clip1;

  const frontOffset =
    ref.x * refNormal.x + ref.y * refNormal.y + frontExtent;

  let added = 0;
  for (const pt of clip2) {
    const separation = pt.x * refNormal.x + pt.y * refNormal.y - frontOffset;
    if (separation <= 0.5) {
      const penetration = Math.max(0.01, -separation);
      out.push({
        bodyA: a,
        bodyB: b,
        nx,
        ny,
        cx: pt.x,
        cy: pt.y,
        penetration: Math.min(penetration, minOverlap + 0.5),
      });
      added++;
    }
  }

  // Guarantee overlapping boxes are always separated even on grazing edge cases
  if (added === 0 && minOverlap > 0) {
    out.push({
      bodyA: a,
      bodyB: b,
      nx,
      ny,
      cx: (a.x + b.x) * 0.5,
      cy: (a.y + b.y) * 0.5,
      penetration: minOverlap,
    });
  }
}

function collideWithBounds(
  b: PillBody,
  width: number,
  height: number,
  out: Contact[],
): void {
  const corners = getObbCorners(b);
  const floorY = height - FLOOR_PADDING;
  const leftX = WALL_PADDING;
  const rightX = width - WALL_PADDING;

  for (const c of corners) {
    if (c.y > floorY) {
      out.push({
        bodyA: null,
        bodyB: b,
        nx: 0,
        ny: -1,
        cx: c.x,
        cy: floorY,
        penetration: c.y - floorY,
      });
    }
    if (c.x < leftX) {
      out.push({
        bodyA: null,
        bodyB: b,
        nx: 1,
        ny: 0,
        cx: leftX,
        cy: c.y,
        penetration: leftX - c.x,
      });
    } else if (c.x > rightX) {
      out.push({
        bodyA: null,
        bodyB: b,
        nx: -1,
        ny: 0,
        cx: rightX,
        cy: c.y,
        penetration: c.x - rightX,
      });
    }
  }
}

function resolveContactImpulse(c: Contact): void {
  const a = c.bodyA;
  const b = c.bodyB;

  const invMassA = a ? a.invMass : 0;
  const invInertiaA = a ? a.invInertia : 0;
  const invMassB = b.invMass;
  const invInertiaB = b.invInertia;

  const rAx = a ? c.cx - a.x : 0;
  const rAy = a ? c.cy - a.y : 0;
  const rBx = c.cx - b.x;
  const rBy = c.cy - b.y;

  const vAx = a ? a.vx - a.omega * rAy : 0;
  const vAy = a ? a.vy + a.omega * rAx : 0;
  const vBx = b.vx - b.omega * rBy;
  const vBy = b.vy + b.omega * rBx;

  const rvx = vBx - vAx;
  const rvy = vBy - vAy;

  const velAlongNormal = rvx * c.nx + rvy * c.ny;
  if (velAlongNormal > 0) return;

  const e =
    Math.abs(velAlongNormal) < RESTITUTION_VELOCITY_THRESHOLD
      ? 0
      : a
        ? Math.min(a.restitution, b.restitution)
        : b.restitution;

  const rACrossN = rAx * c.ny - rAy * c.nx;
  const rBCrossN = rBx * c.ny - rBy * c.nx;

  const denom =
    invMassA +
    invMassB +
    rACrossN * rACrossN * invInertiaA +
    rBCrossN * rBCrossN * invInertiaB;

  if (denom <= 1e-8) return;

  const j = (-(1 + e) * velAlongNormal) / denom;
  const impX = j * c.nx;
  const impY = j * c.ny;

  if (a) {
    a.vx -= impX * invMassA;
    a.vy -= impY * invMassA;
    a.omega -= rACrossN * j * invInertiaA;
  }
  b.vx += impX * invMassB;
  b.vy += impY * invMassB;
  b.omega += rBCrossN * j * invInertiaB;

  // Coulomb friction impulse along contact tangent
  const vAx2 = a ? a.vx - a.omega * rAy : 0;
  const vAy2 = a ? a.vy + a.omega * rAx : 0;
  const vBx2 = b.vx - b.omega * rBy;
  const vBy2 = b.vy + b.omega * rBx;
  const rvx2 = vBx2 - vAx2;
  const rvy2 = vBy2 - vAy2;

  const vn2 = rvx2 * c.nx + rvy2 * c.ny;
  let tx = rvx2 - vn2 * c.nx;
  let ty = rvy2 - vn2 * c.ny;
  const tLen = Math.hypot(tx, ty);
  if (tLen <= 1e-6) return;
  tx /= tLen;
  ty /= tLen;

  const rACrossT = rAx * ty - rAy * tx;
  const rBCrossT = rBx * ty - rBy * tx;
  const tDenom =
    invMassA +
    invMassB +
    rACrossT * rACrossT * invInertiaA +
    rBCrossT * rBCrossT * invInertiaB;

  if (tDenom <= 1e-8) return;

  const mu = a ? Math.sqrt(a.friction * b.friction) : b.friction;
  let jt = -(rvx2 * tx + rvy2 * ty) / tDenom;
  jt = clamp(jt, -j * mu, j * mu);

  const fImpX = jt * tx;
  const fImpY = jt * ty;

  if (a) {
    a.vx -= fImpX * invMassA;
    a.vy -= fImpY * invMassA;
    a.omega -= rACrossT * jt * invInertiaA;
  }
  b.vx += fImpX * invMassB;
  b.vy += fImpY * invMassB;
  b.omega += rBCrossT * jt * invInertiaB;
}

function resolvePositionalCorrection(c: Contact): void {
  const depth = Math.max(0, c.penetration - POSITION_SLOP);
  if (depth <= 0) return;

  const a = c.bodyA;
  const b = c.bodyB;
  const invMassA = a ? a.invMass : 0;
  const invMassB = b.invMass;
  const invSum = invMassA + invMassB;
  if (invSum <= 1e-8) return;

  const corr = (depth / invSum) * POSITION_PERCENT;
  const cx = corr * c.nx;
  const cy = corr * c.ny;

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
  time = 0;

  private nextBodyId = 1;
  private draggedBodyId: number | null = null;
  private dragTarget: Vec2 | null = null;

  constructor(width: number, height: number) {
    this.width = Math.max(320, width);
    this.height = Math.max(240, height);
  }

  resize(width: number, height: number): void {
    const nextW = Math.max(320, width);
    const nextH = Math.max(240, height);
    const scaleX = nextW / this.width;
    const oldHeight = this.height;
    this.width = nextW;
    this.height = nextH;

    // Proportionally reposition existing bodies so they stay inside the arena
    for (const b of this.bodies) {
      b.x = clamp(
        b.x * scaleX,
        WALL_PADDING + b.w * 0.5,
        this.width - WALL_PADDING - b.w * 0.5,
      );
      if (oldHeight > 0) {
        const distFromFloor = oldHeight - b.y;
        b.y = clamp(
          this.height - distFromFloor,
          -b.h,
          this.height - FLOOR_PADDING - b.h * 0.5,
        );
      }
    }
  }

  /**
   * Compute a sensible maximum body cap based on stage area so pills always stay
   * chunky, legible, and stacked cleanly without crushing on narrow screens.
   */
  getMaxBodies(): number {
    const area = this.width * this.height;
    return clamp(Math.floor(area / 11000), 16, 62);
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
    const w = clamp(opts.width, 76, Math.min(280, this.width * 0.42));
    const h = clamp(opts.height, 34, 46);
    const margin = WALL_PADDING + w * 0.55;
    const minX = Math.min(margin, this.width * 0.5);
    const maxX = Math.max(this.width - margin, this.width * 0.5);

    const x =
      opts.x != null
        ? clamp(opts.x, minX, maxX)
        : minX + Math.random() * Math.max(1, maxX - minX);
    const y = opts.y ?? -h * 0.8 - Math.random() * 24;

    const mass = (w * h) / 1000;
    const inertia = (mass * (w * w + h * h)) / 12;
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
      vx: (Math.random() - 0.5) * 90,
      vy: 60 + Math.random() * 80,
      angle: (Math.random() - 0.5) * 0.35,
      omega: (Math.random() - 0.5) * 1.4,
      w,
      h,
      invMass: 1 / mass,
      invInertia: 1 / inertia,
      restitution: 0.24,
      friction: 0.56,
      scale: 0.72,
      opacity: 1,
      highlight: opts.isNewArrival ? 1 : 0,
      isWinner: false,
      isNewArrival: Boolean(opts.isNewArrival),
      retiring: false,
      spawnedAt: this.time,
    };

    this.bodies.push(body);

    if (opts.isNewArrival) {
      this.emitSparks(x, Math.max(18, y + h), PILL_PALETTES[paletteIndex]!.dot, 12);
    }

    // Recycle oldest settled bottom pill when the pit reaches capacity so new names keep raining!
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
    }
  }

  clearBodies(): void {
    this.bodies = [];
    this.draggedBodyId = null;
    this.dragTarget = null;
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
    }
  }

  /**
   * Toss every pill in the pit upward with playful spin!
   */
  shakePile(strength = 1): void {
    for (const b of this.bodies) {
      if (b.retiring) continue;
      b.vx += (Math.random() - 0.5) * 420 * strength;
      b.vy -= (460 + Math.random() * 360) * strength;
      b.omega += (Math.random() - 0.5) * 7 * strength;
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
      const nx = dist > 1 ? dx / dist : (Math.random() - 0.5);
      const ny = dist > 1 ? dy / dist : -1;
      b.vx += nx * power * factor;
      b.vy += (ny - 0.35) * power * factor;
      b.omega += (Math.random() - 0.5) * 6 * factor;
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
    // Left cannon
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
    // Right cannon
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
    // Top shower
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
    // Check topmost bodies first
    for (let i = this.bodies.length - 1; i >= 0; i--) {
      const b = this.bodies[i]!;
      if (b.retiring) continue;
      // Transform point into body local space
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
    // Clicked empty arena space: trigger a playful shockwave ripple!
    this.radialImpulse(x, y, 220, 480);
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
   * Advance the simulation by one fixed step `dt` (seconds, typically 1/60).
   */
  step(dt: number): void {
    const safeDt = clamp(dt, 1 / 240, 1 / 30);
    this.time += safeDt;

    const subDt = safeDt / SUBSTEPS;
    for (let s = 0; s < SUBSTEPS; s++) {
      this.stepSubstep(subDt);
    }

    // Update sparks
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

    // Update confetti particles
    for (const p of this.confetti) {
      p.life += safeDt;
      p.vy += 390 * safeDt;
      // Air drag + gentle flutter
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
    const orbitRadius = Math.min(this.width, this.height) * 0.34;

    // 1. Apply forces & integrate velocities
    for (const b of this.bodies) {
      b.scale += (1 - b.scale) * Math.min(1, subDt * 12);
      if (!b.isWinner) {
        b.highlight = Math.max(0, b.highlight - subDt * 1.9);
      }

      if (b.retiring) {
        b.opacity -= subDt * 3.2;
        b.scale = Math.max(0.4, b.scale - subDt * 0.7);
        b.x += b.vx * subDt;
        b.y += b.vy * subDt;
        b.vy += GRAVITY * 0.45 * subDt;
        continue;
      }

      if (this.draggedBodyId === b.bodyId && this.dragTarget) {
        const dx = this.dragTarget.x - b.x;
        const dy = this.dragTarget.y - b.y;
        b.vx = clamp(dx * 16, -MAX_SPEED, MAX_SPEED);
        b.vy = clamp(dy * 16, -MAX_SPEED, MAX_SPEED);
        b.omega *= 0.85;
      } else if (this.mode === "vortex") {
        // Smooth swirling ring around center stage — leaves center spotlight clear!
        const dx = b.x - cx;
        const dy = b.y - cy;
        const dist = Math.max(12, Math.hypot(dx, dy));
        const nx = dx / dist;
        const ny = dy / dist;
        const radialError = orbitRadius - dist;
        const tangentX = -ny;
        const tangentY = nx;

        const swirlStrength = 760;
        const springStrength = 6.5;

        b.vx +=
          (tangentX * swirlStrength + nx * radialError * springStrength) * subDt;
        b.vy +=
          (tangentY * swirlStrength + ny * radialError * springStrength) * subDt;
        b.vx *= 0.98;
        b.vy *= 0.98;
        // Gently level rotation during vortex
        b.omega += (-b.angle * 3.5 - b.omega * 2.5) * subDt;
      } else {
        b.vy += GRAVITY * subDt;
        b.vx *= 0.998;
        b.vy *= 0.999;
        b.omega *= 0.96;
        // Gentle self-righting torque so names never flip upside down
        if (Math.abs(b.angle) > MAX_TILT_ANGLE * 0.7) {
          b.omega -= b.angle * 4.5 * subDt;
        }
      }

      b.vx = clamp(b.vx, -MAX_SPEED, MAX_SPEED);
      b.vy = clamp(b.vy, -MAX_SPEED, MAX_SPEED);
      b.omega = clamp(b.omega, -MAX_OMEGA, MAX_OMEGA);

      b.x += b.vx * subDt;
      b.y += b.vy * subDt;
      b.angle += b.omega * subDt;

      // Hard clamp tilt so every pill stays right-side-up and legible
      if (b.angle > MAX_TILT_ANGLE) {
        b.angle = MAX_TILT_ANGLE;
        if (b.omega > 0) b.omega *= -0.2;
      } else if (b.angle < -MAX_TILT_ANGLE) {
        b.angle = -MAX_TILT_ANGLE;
        if (b.omega < 0) b.omega *= -0.2;
      }
    }

    // Prune fully faded retired bodies
    if (this.bodies.some((b) => b.retiring && b.opacity <= 0.02)) {
      this.bodies = this.bodies.filter(
        (b) => !(b.retiring && b.opacity <= 0.02),
      );
    }

    // 2. Broadphase + Narrowphase collision detection
    const contacts: Contact[] = [];
    const active = this.bodies.filter((b) => !b.retiring);

    for (let i = 0; i < active.length; i++) {
      const a = active[i]!;
      collideWithBounds(a, this.width, this.height, contacts);
      // Skip inter-pill collisions while orbiting in vortex so pills glide smoothly
      if (this.mode !== "vortex") {
        for (let j = i + 1; j < active.length; j++) {
          collideObbPair(a, active[j]!, contacts);
        }
      }
    }

    // 3. Iterative impulse resolution
    for (let iter = 0; iter < SOLVER_ITERATIONS; iter++) {
      for (let i = 0; i < contacts.length; i++) {
        resolveContactImpulse(contacts[i]!);
      }
    }

    // 4. Multi-pass positional stabilization for crisp zero-overlap stacks
    for (let p = 0; p < POSITION_ITERATIONS; p++) {
      const posContacts: Contact[] = p === 0 ? contacts : [];
      if (p > 0) {
        for (let i = 0; i < active.length; i++) {
          const a = active[i]!;
          collideWithBounds(a, this.width, this.height, posContacts);
          if (this.mode !== "vortex") {
            for (let j = i + 1; j < active.length; j++) {
              collideObbPair(a, active[j]!, posContacts);
            }
          }
        }
      }
      for (let i = 0; i < posContacts.length; i++) {
        resolvePositionalCorrection(posContacts[i]!);
      }
    }

    // Gentle resting-stack sleep damping
    if (this.mode !== "vortex") {
      for (const b of active) {
        if (b.bodyId === this.draggedBodyId) continue;
        const speedSq = b.vx * b.vx + b.vy * b.vy;
        if (speedSq < 42 && Math.abs(b.omega) < 0.14) {
          b.vx *= 0.68;
          b.vy *= 0.68;
          b.omega *= 0.6;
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
