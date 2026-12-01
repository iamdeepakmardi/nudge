"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AppShell } from "@/components/app-shell";
import { CalendarEventsCard } from "@/components/dashboard/calendar-events-card";
import { DeleteMeetingModal } from "@/components/dashboard/delete-meeting-modal";
import { MeetingsList } from "@/components/dashboard/meetings-list";
import {
  CalendarEvent,
  DashboardMeeting,
  STATUSES,
  SearchMatch,
} from "@/components/dashboard/types";
import { useWorkspace } from "@/components/workspace-context";
import { apiFetch } from "@/lib/api";
import { Plus, Search } from "lucide-react";

function DashboardContent() {
  const { workspaces, activeWorkspaceId } = useWorkspace();
  const [meetings, setMeetings] = useState<DashboardMeeting[]>([]);
  const [searchMatches, setSearchMatches] = useState<SearchMatch[] | null>(null);
  const [calendarEvents, setCalendarEvents] = useState<CalendarEvent[]>([]);
  const [workspaceFilter, setWorkspaceFilter] = useState<string>("all");
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<(typeof STATUSES)[number]>("all");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [title, setTitle] = useState("");
  const [meetingUrl, setMeetingUrl] = useState("");
  const [creating, setCreating] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<DashboardMeeting | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadMeetings = useCallback(
    async (q: string, status: string, workspaceId: string, currentPage: number) => {
      const params = new URLSearchParams();
      if (q) params.set("q", q);
      if (status !== "all") params.set("status", status);
      if (workspaceId !== "all") params.set("workspaceId", workspaceId);
      params.set("page", String(currentPage));
      params.set("limit", "12");

      const res = await apiFetch(`/api/meetings?${params.toString()}`);
      if (res.ok) {
        const data = await res.json();
        setMeetings(data.meetings ?? []);
        setTotalPages(data.pagination?.totalPages ?? 1);
      }

      if (q.trim().length >= 2) {
        const ftsParams = new URLSearchParams({ q: q.trim() });
        if (status !== "all") ftsParams.set("status", status);
        if (workspaceId !== "all") ftsParams.set("workspaceId", workspaceId);
        const ftsRes = await apiFetch(`/api/meetings/search?${ftsParams.toString()}`);
        if (ftsRes.ok) {
          const ftsData = await ftsRes.json();
          setSearchMatches(ftsData.meetings ?? []);
        }
      } else {
        setSearchMatches(null);
      }
    },
    []
  );

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadMeetings(query, statusFilter, workspaceFilter, page);
  }, [query, statusFilter, workspaceFilter, page, loadMeetings]);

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
        body: JSON.stringify({
          title: meetingTitle,
          meetingUrl: url,
          ...(activeWorkspaceId ? { workspaceId: activeWorkspaceId } : {}),
        }),
      });
      if (res.ok) {
        setTitle("");
        setMeetingUrl("");
        await loadMeetings(query, statusFilter, workspaceFilter, page);
      }
    } finally {
      setCreating(false);
    }
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    await createMeeting(title, meetingUrl);
  }

  async function deleteMeeting(meetingId: string) {
    setDeleting(true);
    try {
      const res = await apiFetch(`/api/meetings/${meetingId}`, { method: "DELETE" });
      if (res.ok) {
        setDeleteTarget(null);
        await loadMeetings(query, statusFilter, workspaceFilter, page);
      }
    } finally {
      setDeleting(false);
    }
  }

  return (
    <>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-stone-900">Meetings</h1>
          <p className="text-sm text-stone-500">Your recorded and upcoming calls</p>
        </div>
      </div>

      <form
        onSubmit={handleCreate}
        className="border border-stone-200 bg-white rounded-2xl p-4 mb-6 shadow-xs grid sm:grid-cols-3 gap-3"
      >
        <input
          type="text"
          required
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Meeting title (e.g. Sprint Planning)"
          className="px-3.5 py-2 bg-stone-50/70 border border-stone-200 rounded-lg text-sm text-stone-900 placeholder:text-stone-400 focus:bg-white focus:outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-500/15"
        />
        <input
          type="url"
          required
          value={meetingUrl}
          onChange={(e) => setMeetingUrl(e.target.value)}
          placeholder="https://meet.google.com/abc-defg-hij"
          className="px-3.5 py-2 bg-stone-50/70 border border-stone-200 rounded-lg text-sm text-stone-900 placeholder:text-stone-400 focus:bg-white focus:outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-500/15"
        />
        <button
          type="submit"
          disabled={creating}
          className="flex items-center justify-center gap-2 bg-orange-600 hover:bg-orange-700 disabled:opacity-50 text-white font-medium py-2 px-4 rounded-lg text-sm shadow-xs transition-colors cursor-pointer"
        >
          <Plus className="h-4 w-4" />
          {creating ? "Creating..." : "New Meeting"}
        </button>
      </form>

      <CalendarEventsCard events={calendarEvents} onScheduleBot={createMeeting} />

      <div className="flex flex-col sm:flex-row gap-3 mb-6">
        <div className="relative flex-1">
          <Search className="h-4 w-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(1);
            }}
            placeholder="Search titles, summaries, and full-text transcripts..."
            className="w-full pl-10 pr-3 py-2 bg-white border border-stone-200 rounded-lg text-sm text-stone-900 placeholder:text-stone-400 shadow-2xs focus:outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-500/15"
          />
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {workspaces.length > 1 && (
            <select
              value={workspaceFilter}
              onChange={(e) => {
                setWorkspaceFilter(e.target.value);
                setPage(1);
              }}
              className="px-3 py-1.5 rounded-lg text-xs font-medium bg-white text-stone-700 border border-stone-200 focus:outline-none focus:border-orange-500"
            >
              <option value="all">All workspaces</option>
              {workspaces.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
          )}
          {STATUSES.map((s) => (
            <button
              key={s}
              onClick={() => {
                setStatusFilter(s);
                setPage(1);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium capitalize transition-colors cursor-pointer ${
                statusFilter === s
                  ? "bg-orange-600 text-white shadow-xs"
                  : "bg-white text-stone-600 hover:text-stone-900 hover:bg-stone-50 border border-stone-200"
              }`}
            >
              {s}
            </button>
          ))}
        </div>
      </div>

      {searchMatches && searchMatches.length > 0 && (
        <div className="border border-orange-200 bg-orange-50/60 rounded-2xl p-4 mb-6">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-orange-800 mb-3">
            Full-Text Transcript &amp; Summary Matches ({searchMatches.length})
          </h2>
          <div className="space-y-2">
            {searchMatches.map((m) => (
              <Link
                key={m.id}
                href={`/meeting/${m.id}`}
                className="block rounded-xl border border-orange-200/80 bg-white px-3.5 py-2.5 hover:border-orange-400 transition-colors"
              >
                <div className="flex items-center justify-between text-sm font-medium text-stone-900">
                  <span>{m.title}</span>
                  <span className="text-xs text-stone-500 capitalize">{m.status}</span>
                </div>
                {m.matchedSnippet && (
                  <p className="text-xs text-stone-600 mt-1 line-clamp-2">
                    &ldquo;{m.matchedSnippet}&rdquo;
                  </p>
                )}
              </Link>
            ))}
          </div>
        </div>
      )}

      <MeetingsList
        meetings={meetings}
        page={page}
        totalPages={totalPages}
        onPageChange={setPage}
        onReload={() => loadMeetings(query, statusFilter, workspaceFilter, page)}
        onDeleteRequest={setDeleteTarget}
      />

      <DeleteMeetingModal
        target={deleteTarget}
        deleting={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={(id) => void deleteMeeting(id)}
      />
    </>
  );
}

export default function DashboardPage() {
  return (
    <AppShell>
      <DashboardContent />
    </AppShell>
  );
}
