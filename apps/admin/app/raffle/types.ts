export type TicketTypeKey = "STANDARD" | "VIP" | "EXTERNAL" | "STANDBY";

export type RaffleEntry = {
  id: string;
  name: string;
  email: string;
  type: TicketTypeKey;
  scanTime: string | null;
};

export type RaffleEventInfo = {
  id: string;
  name: string | null;
  live: boolean;
  tagline: string | null;
  venue: string | null;
};

export type RaffleResponse = {
  event: RaffleEventInfo;
  entries: RaffleEntry[];
  totalTickets: number;
  scannedCount: number;
};

export type RaffleWinner = {
  id: string;
  entry: RaffleEntry;
  drawnAt: string;
  round: number;
  prize: string | null;
  status: "won" | "skipped";
};

export type RafflePhase = "idle" | "hype" | "reveal";
