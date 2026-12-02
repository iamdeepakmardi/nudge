"use client";

import { useState } from "react";
import { Calendar } from "lucide-react";
import { Spinner } from "@/components/ui/ui";
import { CalendarEvent } from "../types";

interface CalendarEventsCardProps {
  events: CalendarEvent[];
  onScheduleBot: (title: string, meetingUrl: string) => Promise<void>;
}

export function CalendarEventsCard({ events, onScheduleBot }: CalendarEventsCardProps) {
  const [schedulingId, setSchedulingId] = useState<string | null>(null);

  if (events.length === 0) return null;

  async function handleSchedule(ev: CalendarEvent) {
    if (!ev.meetingUrl) return;
    setSchedulingId(ev.id);
    try {
      await onScheduleBot(ev.summary ?? "Calendar Meeting", ev.meetingUrl);
    } finally {
      setSchedulingId(null);
    }
  }

  return (
    <div className="border border-stone-200 bg-white rounded-2xl p-5 mb-6 shadow-xs">
      <div className="flex items-center gap-2 text-sm font-semibold text-stone-900 mb-3">
        <span className="h-7 w-7 rounded-lg bg-orange-50 border border-orange-200 flex items-center justify-center">
          <Calendar className="h-3.5 w-3.5 text-orange-600" />
        </span>
        <span>Upcoming Google Calendar Meetings</span>
      </div>
      <div className="space-y-2">
        {events.slice(0, 5).map((ev) => (
          <div
            key={ev.id}
            className="flex items-center justify-between gap-3 bg-stone-50/80 border border-stone-200/80 rounded-xl px-3.5 py-2.5 text-sm"
          >
            <div className="min-w-0">
              <p className="font-medium text-stone-900 truncate">{ev.summary ?? "Untitled event"}</p>
              <p className="text-xs text-stone-500">
                {ev.start?.dateTime ? new Date(ev.start.dateTime).toLocaleString() : ev.start?.date}
              </p>
            </div>
            {ev.meetingUrl && (
              <button
                onClick={() => void handleSchedule(ev)}
                disabled={schedulingId !== null}
                className="shrink-0 inline-flex items-center gap-1.5 text-xs font-medium bg-white hover:bg-orange-50 disabled:opacity-50 text-stone-700 hover:text-orange-700 border border-stone-200 hover:border-orange-200 px-3 py-1.5 rounded-lg transition-colors cursor-pointer"
              >
                {schedulingId === ev.id && <Spinner className="h-3 w-3" />}
                {schedulingId === ev.id ? "Scheduling..." : "Schedule Bot"}
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
