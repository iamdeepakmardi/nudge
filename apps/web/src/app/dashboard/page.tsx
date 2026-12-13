"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AppShell } from "@/components/app-shell";
import { CalendarEventsCard } from "@/features/dashboard/components/calendar-events-card";
import { WorkspaceQACard } from "@/features/dashboard/components/workspace-qa-card";
import { DeleteMeetingModal } from "@/features/dashboard/components/delete-meeting-modal";
import { MeetingsList } from "@/features/dashboard/components/meetings-list";
import { DashboardMeeting, STATUSES } from "@/features/dashboard/types";
import { useWorkspace } from "@/features/workspaces/context";
import {
  useCreateMeeting,
  useDeleteMeeting,
  useMeetingSearch,
  useMeetings,
} from "@/features/meetings/hooks/use-meetings";
import { useCalendarEvents } from "@/features/settings/hooks/use-settings";
import { ApiError } from "@/lib/api/client";
import { Plus, Search, X } from "lucide-react";
import { Spinner } from "@/components/ui/ui";

function DashboardContent() {
  const { workspaces, activeWorkspaceId } = useWorkspace();
  const [workspaceFilter, setWorkspaceFilter] = useState<string>("all");
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<(typeof STATUSES)[number]>("all");
  const [page, setPage] = useState(1);
  const [title, setTitle] = useState("");
  const [meetingUrl, setMeetingUrl] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<DashboardMeeting | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(query), 250);
    return () => clearTimeout(timer);
  }, [query]);

  const meetingsQuery = useMeetings({
    q: debouncedQuery,
    status: statusFilter,
    workspaceId: workspaceFilter,
    page,
    limit: 12,
  });
  const searchQuery = useMeetingSearch({
    q: debouncedQuery,
    status: statusFilter,
    workspaceId: workspaceFilter,
  });
  const calendarQuery = useCalendarEvents();
  const createMeetingMutation = useCreateMeeting();
  const deleteMeetingMutation = useDeleteMeeting();

  const meetings = meetingsQuery.data?.meetings ?? [];
  const totalPages = meetingsQuery.data?.pagination?.totalPages ?? 1;
  const searchMatches =
    debouncedQuery.trim().length >= 2 ? (searchQuery.data?.meetings ?? null) : null;
  const calendarEvents = Array.isArray(calendarQuery.data?.events)
    ? calendarQuery.data.events
    : [];
  const creating = createMeetingMutation.isPending;
  const deleting = deleteMeetingMutation.isPending;

  async function createMeeting(meetingTitle: string, url: string) {
    setActionError(null);
    try {
      await createMeetingMutation.mutateAsync({
        title: meetingTitle,
        meetingUrl: url,
        ...(activeWorkspaceId ? { workspaceId: activeWorkspaceId } : {}),
      });
      setTitle("");
      setMeetingUrl("");
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : "Failed to create meeting.");
    }
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    await createMeeting(title, meetingUrl);
  }

  async function deleteMeeting(meetingId: string) {
    setActionError(null);
    try {
      await deleteMeetingMutation.mutateAsync(meetingId);
      setDeleteTarget(null);
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : "Failed to delete meeting.");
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
          aria-label="Meeting title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Meeting title (e.g. Sprint Planning)"
          className="px-3.5 py-2 bg-stone-50/70 border border-stone-200 rounded-lg text-sm text-stone-900 placeholder:text-stone-400 focus:bg-white focus:outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-500/15"
        />
        <input
          type="url"
          required
          aria-label="Meeting URL"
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
          {creating ? <Spinner /> : <Plus className="h-4 w-4" />}
          {creating ? "Creating..." : "New Meeting"}
        </button>
      </form>

      {actionError && (
        <div
          role="alert"
          className="mb-6 border border-red-200 bg-red-50 text-red-700 text-sm rounded-xl px-4 py-2.5 flex items-center justify-between gap-2 animate-in fade-in duration-150"
        >
          <span>{actionError}</span>
          <button
            type="button"
            onClick={() => setActionError(null)}
            aria-label="Dismiss error"
            className="p-1 text-red-600 hover:text-red-900 rounded cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <CalendarEventsCard events={calendarEvents} onScheduleBot={createMeeting} />

      <WorkspaceQACard
        workspaceId={activeWorkspaceId}
        workspaceName={workspaces.find((w) => w.id === activeWorkspaceId)?.name}
      />

      <div className="flex flex-col sm:flex-row gap-3 mb-6">
        <div className="relative flex-1">
          <Search className="h-4 w-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            aria-label="Search meetings and transcripts"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(1);
            }}
            placeholder="Search titles, summaries, and full-text transcripts..."
            className="w-full pl-10 pr-9 py-2 bg-white border border-stone-200 rounded-lg text-sm text-stone-900 placeholder:text-stone-400 shadow-2xs focus:outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-500/15"
          />
          {debouncedQuery.trim().length >= 2 && searchQuery.isFetching && (
            <Spinner className="h-4 w-4 text-orange-600 absolute right-3 top-1/2 -translate-y-1/2" />
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {workspaces.length > 1 && (
            <select
              aria-label="Filter by workspace"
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
        isLoading={meetingsQuery.isLoading}
        isFetching={meetingsQuery.isFetching}
        isError={meetingsQuery.isError}
        onRetry={() => void meetingsQuery.refetch()}
        page={page}
        totalPages={totalPages}
        onPageChange={setPage}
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
