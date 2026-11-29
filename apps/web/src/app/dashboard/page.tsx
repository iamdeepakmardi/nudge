"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AppShell } from "@/components/app-shell";
import { apiFetch } from "@/lib/api";
import type { Meeting } from "@nudge/types";
import { Calendar, Search, Video, Plus, Pencil, Trash2, Check, X } from "lucide-react";

const STATUSES = ["all", "completed", "recording", "processing", "scheduled", "failed"] as const;

interface CalendarEvent {
  id: string;
  summary?: string;
  meetingUrl?: string | null;
  start?: { dateTime?: string; date?: string };
}

interface SearchMatch {
  id: string;
  title: string;
  meetingUrl: string;
  status: string;
  createdAt: string;
  sentimentLabel?: string | null;
  matchedSnippet?: string | null;
}

export default function DashboardPage() {
  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [searchMatches, setSearchMatches] = useState<SearchMatch[] | null>(null);
  const [calendarEvents, setCalendarEvents] = useState<CalendarEvent[]>([]);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<(typeof STATUSES)[number]>("all");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [title, setTitle] = useState("");
  const [meetingUrl, setMeetingUrl] = useState("");
  const [creating, setCreating] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState("");

  const loadMeetings = useCallback(async (q: string, status: string, currentPage: number) => {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (status !== "all") params.set("status", status);
    params.set("page", String(currentPage));
    params.set("limit", "12");

    const res = await apiFetch(`/api/meetings?${params.toString()}`);
    if (res.ok) {
      const data = await res.json();
      setMeetings(data.meetings ?? []);
      setTotalPages(data.pagination?.totalPages ?? 1);
    }

    if (q.trim().length >= 2) {
      const ftsRes = await apiFetch(`/api/meetings/search?q=${encodeURIComponent(q.trim())}`);
      if (ftsRes.ok) {
        const ftsData = await ftsRes.json();
        setSearchMatches(ftsData.meetings ?? []);
      }
    } else {
      setSearchMatches(null);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadMeetings(query, statusFilter, page);
  }, [query, statusFilter, page, loadMeetings]);

  useEffect(() => {
    apiFetch("/api/calendar/events")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (Array.isArray(data?.events)) setCalendarEvents(data.events);
      })
      .catch(() => {});
  }, []);

  async function createMeeting(meetingTitle: string, url: string) {
    setCreating(true);
    try {
      const res = await apiFetch("/api/meetings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: meetingTitle, meetingUrl: url }),
      });
      if (res.ok) {
        setTitle("");
        setMeetingUrl("");
        await loadMeetings(query, statusFilter, page);
      }
    } finally {
      setCreating(false);
    }
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    await createMeeting(title, meetingUrl);
  }

  async function saveRename(meetingId: string) {
    if (!editingTitle.trim()) return;
    const res = await apiFetch(`/api/meetings/${meetingId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: editingTitle.trim() }),
    });
    if (res.ok) {
      setEditingId(null);
      await loadMeetings(query, statusFilter, page);
    }
  }

  async function deleteMeeting(meetingId: string) {
    const res = await apiFetch(`/api/meetings/${meetingId}`, { method: "DELETE" });
    if (res.ok) {
      await loadMeetings(query, statusFilter, page);
    }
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
      <form
        onSubmit={handleCreate}
        className="border border-zinc-800 bg-zinc-900/50 rounded-xl p-4 mb-6 grid sm:grid-cols-3 gap-3"
      >
        <input
          type="text"
          required
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Meeting title (e.g. Sprint Planning)"
          className="px-3 py-2 bg-zinc-950 border border-zinc-800 rounded-md text-sm focus:outline-none focus:border-indigo-500"
        />
        <input
          type="url"
          required
          value={meetingUrl}
          onChange={(e) => setMeetingUrl(e.target.value)}
          placeholder="https://meet.google.com/abc-defg-hij"
          className="px-3 py-2 bg-zinc-950 border border-zinc-800 rounded-md text-sm focus:outline-none focus:border-indigo-500"
        />
        <button
          type="submit"
          disabled={creating}
          className="flex items-center justify-center gap-2 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-medium py-2 px-4 rounded-md text-sm transition-colors"
        >
          <Plus className="h-4 w-4" />
          {creating ? "Creating..." : "New Meeting"}
        </button>
      </form>

      {/* Upcoming Calendar Events */}
      {calendarEvents.length > 0 && (
        <div className="border border-zinc-800 bg-zinc-900/40 rounded-xl p-4 mb-6">
          <div className="flex items-center gap-2 text-sm font-medium mb-3">
            <Calendar className="h-4 w-4 text-indigo-400" />
            <span>Upcoming Google Calendar Meetings</span>
          </div>
          <div className="space-y-2">
            {calendarEvents.slice(0, 5).map((ev) => (
              <div
                key={ev.id}
                className="flex items-center justify-between gap-3 bg-zinc-950/70 border border-zinc-800/70 rounded-lg px-3 py-2 text-sm"
              >
                <div className="min-w-0">
                  <p className="font-medium truncate">{ev.summary ?? "Untitled event"}</p>
                  <p className="text-xs text-zinc-500">
                    {ev.start?.dateTime ? new Date(ev.start.dateTime).toLocaleString() : ev.start?.date}
                  </p>
                </div>
                {ev.meetingUrl && (
                  <button
                    onClick={() => createMeeting(ev.summary ?? "Calendar Meeting", ev.meetingUrl!)}
                    className="shrink-0 text-xs bg-zinc-800 hover:bg-zinc-700 px-3 py-1.5 rounded-md transition-colors"
                  >
                    Schedule Bot
                  </button>
                )}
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
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(1);
            }}
            placeholder="Search titles, summaries, and full-text transcripts..."
            className="w-full pl-9 pr-3 py-2 bg-zinc-900 border border-zinc-800 rounded-md text-sm focus:outline-none focus:border-indigo-500"
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {STATUSES.map((s) => (
            <button
              key={s}
              onClick={() => {
                setStatusFilter(s);
                setPage(1);
              }}
              className={`px-3 py-1.5 rounded-md text-xs capitalize transition-colors ${
                statusFilter === s
                  ? "bg-indigo-600 text-white"
                  : "bg-zinc-900 text-zinc-400 hover:text-white border border-zinc-800"
              }`}
            >
              {s}
            </button>
          ))}
        </div>
      </div>

      {/* Full-text transcript matches */}
      {searchMatches && searchMatches.length > 0 && (
        <div className="border border-indigo-500/30 bg-indigo-500/5 rounded-xl p-4 mb-6">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-indigo-300 mb-3">
            Full-Text Transcript & Summary Matches ({searchMatches.length})
          </h2>
          <div className="space-y-2">
            {searchMatches.map((m) => (
              <Link
                key={m.id}
                href={`/meeting/${m.id}`}
                className="block rounded-lg border border-zinc-800 bg-zinc-950/70 px-3 py-2 hover:border-indigo-500/50"
              >
                <div className="flex items-center justify-between text-sm font-medium">
                  <span>{m.title}</span>
                  <span className="text-xs text-zinc-500 capitalize">{m.status}</span>
                </div>
                {m.matchedSnippet && (
                  <p className="text-xs text-zinc-400 mt-1 line-clamp-2">&ldquo;{m.matchedSnippet}&rdquo;</p>
                )}
              </Link>
            ))}
          </div>
        </div>
      )}

      {/* Meetings List */}
      {meetings.length === 0 ? (
        <div className="border border-zinc-800 bg-zinc-900/30 rounded-xl p-12 text-center">
          <Video className="h-8 w-8 text-zinc-600 mx-auto mb-3" />
          <p className="text-sm text-zinc-400">No meetings found. Create one above to get started.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {meetings.map((m) => (
            <div
              key={m.id}
              className="border border-zinc-800 bg-zinc-900/40 hover:border-zinc-700 rounded-xl p-4 transition-colors"
            >
              <div className="flex items-center justify-between gap-4">
                <div className="min-w-0 flex-1">
                  {editingId === m.id ? (
                    <div className="flex items-center gap-2">
                      <input
                        value={editingTitle}
                        onChange={(e) => setEditingTitle(e.target.value)}
                        className="px-2 py-1 bg-zinc-950 border border-zinc-700 rounded text-sm flex-1"
                      />
                      <button
                        onClick={() => void saveRename(m.id)}
                        className="p-1 text-emerald-400 hover:bg-zinc-800 rounded"
                        title="Save"
                      >
                        <Check className="h-4 w-4" />
                      </button>
                      <button
                        onClick={() => setEditingId(null)}
                        className="p-1 text-zinc-400 hover:bg-zinc-800 rounded"
                        title="Cancel"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  ) : (
                    <Link href={`/meeting/${m.id}`} className="block">
                      <h2 className="font-medium truncate hover:text-indigo-400">{m.title}</h2>
                      <p className="text-xs text-zinc-500 truncate mt-0.5">{m.meetingUrl}</p>
                    </Link>
                  )}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span
                    className={`text-xs px-2.5 py-1 rounded-full capitalize ${
                      m.status === "completed"
                        ? "bg-emerald-500/10 text-emerald-400 border border-emerald-500/20"
                        : m.status === "processing" || m.status === "recording"
                          ? "bg-amber-500/10 text-amber-400 border border-amber-500/20"
                          : m.status === "failed"
                            ? "bg-red-500/10 text-red-400 border border-red-500/20"
                            : "bg-zinc-800 text-zinc-300"
                    }`}
                  >
                    {m.status}
                  </span>
                  <button
                    onClick={() => {
                      setEditingId(m.id);
                      setEditingTitle(m.title);
                    }}
                    className="p-1.5 text-zinc-400 hover:text-white hover:bg-zinc-800 rounded"
                    title="Rename meeting"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    onClick={() => void deleteMeeting(m.id)}
                    className="p-1.5 text-zinc-400 hover:text-red-400 hover:bg-zinc-800 rounded"
                    title="Delete meeting"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>
          ))}

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="flex items-center justify-between pt-4 text-xs text-zinc-400">
              <span>
                Page {page} of {totalPages}
              </span>
              <div className="flex gap-2">
                <button
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="px-3 py-1.5 rounded border border-zinc-800 bg-zinc-900 disabled:opacity-40"
                >
                  Previous
                </button>
                <button
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="px-3 py-1.5 rounded border border-zinc-800 bg-zinc-900 disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </AppShell>
  );
}
