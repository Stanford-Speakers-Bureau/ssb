"use client";

import { useState } from "react";
import { ArrowDownTrayIcon } from "@heroicons/react/16/solid";
import { Button } from "@/app/components/ui";

type Ticket = {
  name: string | null;
  email: string;
  type: string | null;
  scan_time: string | null;
};

function escapeCsvValue(value: string): string {
  return /[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

export function DownloadCheckedInButton({
  eventId,
  eventName,
}: {
  eventId: string;
  eventName: string;
}) {
  const [loading, setLoading] = useState(false);

  async function download() {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        eventId,
        scanned: "true",
        limit: "100000",
        offset: "0",
      });
      const response = await fetch(`/api/tickets?${params}`);
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Failed to download");

      const tickets = ((data.tickets as Ticket[]) || []).sort((a, b) =>
        (a.scan_time ?? "").localeCompare(b.scan_time ?? ""),
      );
      const rows = [
        ["Name", "Email", "Type", "Checked in at"],
        ...tickets.map((t) => [
          t.name || "",
          t.email,
          t.type || "",
          t.scan_time ? new Date(t.scan_time).toLocaleString() : "",
        ]),
      ];
      const csv = rows.map((r) => r.map(escapeCsvValue).join(",")).join("\n");

      const url = URL.createObjectURL(
        new Blob([csv], { type: "text/csv;charset=utf-8" }),
      );
      const slug =
        eventName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") ||
        "event";
      const link = document.createElement("a");
      link.href = url;
      link.download = `checked-in-${slug}.csv`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      alert(err instanceof Error ? err.message : "Failed to download");
    } finally {
      setLoading(false);
    }
  }

  return (
    <Button
      onClick={download}
      disabled={loading}
      aria-label="Download checked-in attendees as CSV"
      title="Download checked-in attendees as CSV"
      className="inline-flex items-center gap-2"
    >
      <ArrowDownTrayIcon className="size-4 shrink-0" aria-hidden="true" />
      <span className="hidden sm:inline">
        {loading ? "Downloading…" : "Download checked-in"}
      </span>
    </Button>
  );
}
