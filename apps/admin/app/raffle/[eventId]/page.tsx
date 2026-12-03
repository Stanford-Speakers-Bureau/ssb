import { EventSync } from "@/app/EventSync";
import RaffleClient from "../RaffleClient";

export default async function RaffleEventPage({
  params,
}: {
  params: Promise<{ eventId: string }>;
}) {
  const { eventId } = await params;
  return (
    <>
      <EventSync eventId={eventId} />
      <RaffleClient />
    </>
  );
}
