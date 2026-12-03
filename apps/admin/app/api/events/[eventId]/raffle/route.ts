import { NextResponse } from "next/server";
import { requireAnyPermission } from "@/app/lib/permissions";
import { isValidUUID } from "@/app/lib/validation";
import {
  formatDisplayName,
  normalizeTicketType,
} from "@/app/raffle/raffle-selection";
import {
  and,
  count,
  db,
  eq,
  events,
  inArray,
  tickets,
  userProfiles,
} from "@ssb/db";

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ eventId: string }> },
) {
  try {
    const { eventId } = await params;

    if (!eventId || !isValidUUID(eventId)) {
      return NextResponse.json(
        { error: "Valid event ID is required" },
        { status: 400 },
      );
    }

    const auth = await requireAnyPermission(
      ["tickets.view", "tickets.scan"],
      eventId,
    );
    if (!auth.authorized) {
      return NextResponse.json({ error: auth.error }, { status: 401 });
    }

    const [event, scannedTickets, totalTicketsResult] = await Promise.all([
      db.query.events.findFirst({
        where: eq(events.id, eventId),
        columns: {
          id: true,
          name: true,
          live: true,
          tagline: true,
          venue: true,
        },
      }),
      db.query.tickets.findMany({
        where: and(eq(tickets.eventId, eventId), eq(tickets.scanned, true)),
        columns: {
          id: true,
          name: true,
          email: true,
          type: true,
          scanTime: true,
        },
      }),
      db
        .select({ value: count() })
        .from(tickets)
        .where(eq(tickets.eventId, eventId)),
    ]);

    if (!event) {
      return NextResponse.json({ error: "Event not found" }, { status: 404 });
    }

    // Look up Stanford SSO display names for any checked-in tickets missing a name
    const emailsNeedingName = Array.from(
      new Set(
        scannedTickets
          .filter((t) => !t.name?.trim())
          .flatMap((t) => {
            const normalized = normalizeEmail(t.email);
            return normalized && normalized !== t.email
              ? [t.email, normalized]
              : [t.email];
          }),
      ),
    );

    const profileRows =
      emailsNeedingName.length > 0
        ? await db.query.userProfiles.findMany({
            where: inArray(userProfiles.email, emailsNeedingName),
            columns: {
              email: true,
              displayName: true,
            },
          })
        : [];

    const displayNameByEmail = new Map<string, string>();
    for (const profile of profileRows) {
      const normalized = normalizeEmail(profile.email);
      if (profile.displayName?.trim() && !displayNameByEmail.has(normalized)) {
        displayNameByEmail.set(normalized, profile.displayName.trim());
      }
    }

    const entries = scannedTickets
      .map((t) => ({
        id: t.id,
        name: formatDisplayName(
          t.name,
          displayNameByEmail.get(normalizeEmail(t.email)),
          t.email,
        ),
        email: t.email,
        type: normalizeTicketType(t.type),
        scanTime: t.scanTime?.toISOString() ?? null,
      }))
      .sort((a, b) => {
        if (a.scanTime && b.scanTime) {
          return a.scanTime.localeCompare(b.scanTime);
        }
        if (a.scanTime) return -1;
        if (b.scanTime) return 1;
        return a.name.localeCompare(b.name);
      });

    return NextResponse.json({
      event: {
        id: event.id,
        name: event.name,
        live: event.live ?? false,
        tagline: event.tagline ?? null,
        venue: event.venue ?? null,
      },
      entries,
      totalTickets: totalTicketsResult[0]?.value ?? entries.length,
      scannedCount: entries.length,
    });
  } catch (error) {
    console.error("Raffle data fetch error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}
