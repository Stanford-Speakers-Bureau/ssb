import { beforeEach, describe, expect, mock, test } from "bun:test";
import { mockModule } from "@/tests/helpers/scoped-module-mock";

const EVENT_ID = "00000000-0000-4000-8000-000000000501";

let authResult:
  | { authorized: true; email: string; adminClient: unknown }
  | { authorized: false; error: string } = {
  authorized: true,
  email: "admin@stanford.edu",
  adminClient: {},
};

let eventRow: {
  id: string;
  name: string | null;
  live: boolean;
  tagline: string | null;
  venue: string | null;
} | null = null;

let scannedTicketRows: Array<{
  id: string;
  name: string | null;
  email: string;
  type: string;
  scanTime: Date | null;
}> = [];

let profileRows: Array<{
  email: string;
  displayName: string;
}> = [];

let totalTicketCount = 0;

function makeTable(name: string, columns: string[]) {
  return Object.fromEntries([
    ["__table", name],
    ...columns.map((c) => [c, `${name}.${c}`]),
  ]);
}

const requireAnyPermissionMock = mock(async () => authResult);

const dbMock = {
  query: {
    events: {
      findFirst: mock(async () => eventRow),
    },
    tickets: {
      findMany: mock(async () => scannedTicketRows),
    },
    userProfiles: {
      findMany: mock(async () => profileRows),
    },
  },
  select: mock(() => ({
    from: () => ({
      where: async () => [{ value: totalTicketCount }],
    }),
  })),
};

mockModule("@/app/lib/permissions", () => ({
  requireAnyPermission: requireAnyPermissionMock,
}));

mockModule("@ssb/db", () => ({
  db: dbMock,
  and: (...args: unknown[]) => ({ op: "and", args }),
  eq: (col: unknown, val: unknown) => ({ op: "eq", col, val }),
  inArray: (col: unknown, vals: unknown[]) => ({ op: "inArray", col, vals }),
  count: () => "count(*)",
  events: makeTable("events", ["id", "name", "live", "tagline", "venue"]),
  tickets: makeTable("tickets", ["id", "eventId", "scanned", "name", "email", "type", "scanTime"]),
  userProfiles: makeTable("userProfiles", ["email", "displayName"]),
}));

const { GET } = await import("@/app/api/events/[eventId]/raffle/route");

describe("GET /api/events/[eventId]/raffle", () => {
  beforeEach(() => {
    authResult = {
      authorized: true,
      email: "admin@stanford.edu",
      adminClient: {},
    };
    eventRow = {
      id: EVENT_ID,
      name: "Autumn Speaker Night",
      live: true,
      tagline: "An unforgettable evening",
      venue: "Memorial Auditorium",
    };
    scannedTicketRows = [
      {
        id: "t-2",
        name: "Grace Hopper",
        email: "grace@stanford.edu",
        type: "VIP",
        scanTime: new Date("2026-12-02T18:05:00.000Z"),
      },
      {
        id: "t-1",
        name: null,
        email: "ada@stanford.edu",
        type: "STANDARD",
        scanTime: new Date("2026-12-02T18:01:00.000Z"),
      },
      {
        id: "t-3",
        name: "   ",
        email: "alan.turing@stanford.edu",
        type: "STANDBY",
        scanTime: new Date("2026-12-02T18:03:00.000Z"),
      },
    ];
    profileRows = [
      {
        email: "ada@stanford.edu",
        displayName: "Ada Lovelace",
      },
    ];
    totalTicketCount = 120;
    requireAnyPermissionMock.mockClear();
  });

  test("rejects invalid event UUIDs with 400", async () => {
    const res = await GET(new Request("http://localhost/api/events/bad/raffle"), {
      params: Promise.resolve({ eventId: "not-a-uuid" }),
    });
    expect(res.status).toBe(400);
  });

  test("rejects unauthorized requests with 401", async () => {
    authResult = { authorized: false, error: "Not authorized" };
    const res = await GET(
      new Request(`http://localhost/api/events/${EVENT_ID}/raffle`),
      { params: Promise.resolve({ eventId: EVENT_ID }) },
    );
    expect(res.status).toBe(401);
  });

  test("returns 404 when event does not exist", async () => {
    eventRow = null;
    const res = await GET(
      new Request(`http://localhost/api/events/${EVENT_ID}/raffle`),
      { params: Promise.resolve({ eventId: EVENT_ID }) },
    );
    expect(res.status).toBe(404);
  });

  test("returns checked-in entries sorted by scanTime with profile & email name fallbacks", async () => {
    const res = await GET(
      new Request(`http://localhost/api/events/${EVENT_ID}/raffle`),
      { params: Promise.resolve({ eventId: EVENT_ID }) },
    );
    expect(res.status).toBe(200);

    const body = (await res.json()) as {
      event: { id: string; name: string; live: boolean };
      entries: Array<{ id: string; name: string; email: string; type: string }>;
      totalTickets: number;
      scannedCount: number;
    };

    expect(body.event.id).toBe(EVENT_ID);
    expect(body.event.name).toBe("Autumn Speaker Night");
    expect(body.totalTickets).toBe(120);
    expect(body.scannedCount).toBe(3);

    expect(body.entries.map((e) => ({ id: e.id, name: e.name, type: e.type }))).toEqual([
      { id: "t-1", name: "Ada Lovelace", type: "STANDARD" },
      { id: "t-3", name: "Alan Turing", type: "STANDBY" },
      { id: "t-2", name: "Grace Hopper", type: "VIP" },
    ]);
  });
});
