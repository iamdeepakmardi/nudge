"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AppShell } from "@/components/app-shell";
import type { Meeting } from "@nudge/types";
import { Calendar, Search, Video, Plus } from "lucide-react";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";
const STATUSES = ["all", "completed", "processing", "scheduled"] as const;

interface CalendarEvent {
  id: string;
  summary?: string;
  hangoutLink?: string;
  start?: { dateTime?: string };
}

export default function DashboardPage() {
  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [calendarEvents, setCalendarEvents] = useState<CalendarEvent[]>([]);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<(typeof STATUSES)[number]>("all");
  const [title, setTitle] = useState("");
  const [meetingUrl, setMeetingUrl] = useState("");
  const [creating, setCreating] = useState(false);

  async function loadMeetings(q: string, status: string) {
    const token = localStorage.getItem("nudge_token");
    if (!token) return;
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (status !== "all") params.set("status", status);
    const res = await fetch(`${API_URL}/api/meetings?${params.toString()}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.ok) {
      const data = await res.json();
      setMeetings(data.meetings);
    }
  }

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadMeetings(query, statusFilter);
  }, [query, statusFilter]);

  useEffect(() => {
    const token = localStorage.getItem("nudge_token");
    const googleToken = localStorage.getItem("nudge_google_token");
    if (!token || !googleToken) return;
    fetch(`${API_URL}/api/calendar/events`, {
      headers: {
        Authorization: `Bearer ${token}`,
        "x-google-token": googleToken,
      },
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (Array.isArray(data?.events)) setCalendarEvents(data.events);
      })
      .catch(() => {});
  }, []);

  async function createMeeting(meetingTitle: string, url: string) {
    const token = localStorage.getItem("nudge_token");
    if (!token) return;
    setCreating(true);
    try {
      const res = await fetch(`${API_URL}/api/meetings`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ title: meetingTitle, meetingUrl: url }),
      });
      if (res.ok) {
        setTitle("");
        setMeetingUrl("");
        await loadMeetings(query, statusFilter);
      }
    } finally {
      setCreating(false);
    }
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    await createMeeting(title, meetingUrl);
  }

  return (
    <AppShell>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold">Meetings</h1>
          <p className="text-sm text-zinc-400">Your recorded and upcoming calls</p>
        </div>
      </div>

      {/* Create Meeting */}
      <form onSubmit={handleCreate} className="flex flex-col sm:flex-row gap-2 mb-6">
        <input
          type="text"
          required
          placeholder="Meeting title..."
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          className="flex-1 px-3 py-2 bg-zinc-900 border border-zinc-800 rounded-md text-sm focus:outline-none focus:border-indigo-500"
        />
        <input
          type="url"
          required
          placeholder="https://meet.google.com/..."
          value={meetingUrl}
          onChange={(e) => setMeetingUrl(e.target.value)}
          className="flex-1 px-3 py-2 bg-zinc-900 border border-zinc-800 rounded-md text-sm focus:outline-none focus:border-indigo-500"
        />
        <button
          type="submit"
          disabled={creating}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white rounded-md text-sm font-medium"
        >
          <Plus className="h-4 w-4" />
          {creating ? "Adding..." : "Add Meeting"}
        </button>
      </form>

      {/* Google Calendar Upcoming Events */}
      {calendarEvents.length > 0 && (
        <div className="mb-6 p-4 rounded-lg border border-zinc-800 bg-zinc-900/30">
          <div className="flex items-center gap-2 text-xs font-semibold text-indigo-400 mb-3">
            <Calendar className="h-3.5 w-3.5" />
            Upcoming Google Calendar Meetings
          </div>
          <div className="space-y-2">
            {calendarEvents.slice(0, 3).map((ev) => (
              <div key={ev.id} className="flex items-center justify-between gap-3 text-sm">
                <div className="truncate">
                  <span className="text-zinc-200">{ev.summary ?? "Untitled event"}</span>
                  {ev.start?.dateTime && (
                    <span className="text-xs text-zinc-500 ml-2">
                      {new Date(ev.start.dateTime).toLocaleString()}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => createMeeting(ev.summary ?? "Calendar Meeting", ev.hangoutLink!)}
                  className="px-2.5 py-1 rounded text-xs bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-200 shrink-0"
                >
                  Import
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Search & Filter */}
      <div className="flex flex-col sm:flex-row gap-3 mb-6">
        <div className="relative flex-1">
          <Search className="h-4 w-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Search meetings..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="w-full pl-9 pr-4 py-2 bg-zinc-900 border border-zinc-800 rounded-md text-sm focus:outline-none focus:border-indigo-500"
          />
        </div>
        <div className="flex gap-2">
          {STATUSES.map((s) => (
            <button
              key={s}
              onClick={() => setStatusFilter(s)}
              className={`px-3 py-2 rounded-md text-xs capitalize border transition-colors ${
                statusFilter === s
                  ? "bg-indigo-600 border-indigo-500 text-white"
                  : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-white"
              }`}
            >
              {s}
            </button>
          ))}
        </div>
      </div>

      {/* Meeting List */}
      <div className="space-y-3">
        {meetings.map((meeting) => (
          <Link
            key={meeting.id}
            href={`/meeting/${meeting.id}`}
            className="block p-4 rounded-lg border border-zinc-800 bg-zinc-900/40 hover:bg-zinc-900 transition-colors"
          >
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <Video className="h-4 w-4 text-indigo-400 shrink-0" />
                <div>
                  <h2 className="font-medium text-sm sm:text-base">{meeting.title}</h2>
                  <p className="text-xs text-zinc-500">{meeting.meetingUrl}</p>
                </div>
              </div>
              <span className="text-xs px-2.5 py-1 rounded-full border border-zinc-700 bg-zinc-800 text-zinc-300 capitalize">
                {meeting.status}
              </span>
            </div>
          </Link>
        ))}
        {meetings.length === 0 && (
          <p className="text-sm text-zinc-500 py-8 text-center">No meetings yet. Add one above!</p>
        )}
      </div>
    </AppShell>
  );
}
