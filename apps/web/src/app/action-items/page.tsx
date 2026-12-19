"use client";

import { useState } from "react";
import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import {
  BarChart3,
  CheckCircle2,
  Circle,
  Clock,
  ExternalLink,
  Search,
  Users,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { Skeleton, Spinner } from "@/components/ui/ui";
import { useWorkspace } from "@/features/workspaces/context";
import {
  useWorkspaceActionItems,
  useWorkspaceAnalytics,
} from "@/features/workspaces/hooks/use-workspaces";
import { meetingsApi } from "@/features/meetings/api";
import { ApiError } from "@/lib/api/client";
import { queryKeys } from "@/lib/query-keys";

function formatHours(sec: number): string {
  if (sec <= 0) return "0m";
  const hours = Math.floor(sec / 3600);
  const mins = Math.round((sec % 3600) / 60);
  if (hours === 0) return `${mins}m`;
  return `${hours}h ${mins}m`;
}

function ActionItemsContent() {
  const queryClient = useQueryClient();
  const { activeWorkspaceId, workspaces } = useWorkspace();
  const activeWorkspace = workspaces.find((w) => w.id === activeWorkspaceId) ?? null;

  const [statusFilter, setStatusFilter] = useState<"all" | "open" | "done">("open");
  const [search, setSearch] = useState("");
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const itemsQuery = useWorkspaceActionItems(activeWorkspaceId, {
    status: statusFilter,
    q: search,
  });
  const analyticsQuery = useWorkspaceAnalytics(activeWorkspaceId);

  const items = itemsQuery.data?.actionItems ?? [];
  const analytics = analyticsQuery.data?.analytics ?? null;

  async function toggleDone(meetingId: string, itemId: string, currentDone: boolean) {
    setError(null);
    setTogglingId(itemId);
    try {
      await meetingsApi.updateActionItem(meetingId, itemId, { done: !currentDone });
      if (activeWorkspaceId) {
        await Promise.all([
          queryClient.invalidateQueries({
            queryKey: ["workspaces", activeWorkspaceId, "action-items"],
          }),
          queryClient.invalidateQueries({
            queryKey: queryKeys.workspaces.analytics(activeWorkspaceId),
          }),
          queryClient.invalidateQueries({
            queryKey: queryKeys.meetings.detail(meetingId),
          }),
        ]);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to update action item.");
    } finally {
      setTogglingId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-stone-900">
          Action Items &amp; Analytics
        </h1>
        <p className="text-sm text-stone-500">
          {activeWorkspace
            ? `Tasks and meeting insights across ${activeWorkspace.name}`
            : "Select a workspace to view tasks and insights"}
        </p>
      </div>

      {/* Analytics summary cards */}
      {analyticsQuery.isLoading ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-24 rounded-2xl" />
          ))}
        </div>
      ) : analytics ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="border border-stone-200 bg-white rounded-2xl p-4 shadow-xs">
            <div className="flex items-center justify-between text-xs font-medium text-stone-500 mb-1.5">
              <span>Total Meetings</span>
              <BarChart3 className="h-4 w-4 text-orange-500" />
            </div>
            <div className="text-2xl font-bold text-stone-900">
              {analytics.totalMeetings}
            </div>
            <p className="text-xs text-stone-500 mt-1">
              {analytics.meetingsLast7Days} in the last 7 days
            </p>
          </div>

          <div className="border border-stone-200 bg-white rounded-2xl p-4 shadow-xs">
            <div className="flex items-center justify-between text-xs font-medium text-stone-500 mb-1.5">
              <span>Recorded Time</span>
              <Clock className="h-4 w-4 text-orange-500" />
            </div>
            <div className="text-2xl font-bold text-stone-900">
              {formatHours(analytics.totalDurationSec)}
            </div>
            <p className="text-xs text-stone-500 mt-1">
              {analytics.completedMeetings} completed calls
            </p>
          </div>

          <div className="border border-stone-200 bg-white rounded-2xl p-4 shadow-xs">
            <div className="flex items-center justify-between text-xs font-medium text-stone-500 mb-1.5">
              <span>Open Action Items</span>
              <Circle className="h-4 w-4 text-orange-500" />
            </div>
            <div className="text-2xl font-bold text-stone-900">
              {analytics.openActionItems}
            </div>
            <p className="text-xs text-stone-500 mt-1">
              {analytics.totalActionItems} total tasks
            </p>
          </div>

          <div className="border border-stone-200 bg-white rounded-2xl p-4 shadow-xs">
            <div className="flex items-center justify-between text-xs font-medium text-stone-500 mb-1.5">
              <span>Completion Rate</span>
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            </div>
            <div className="text-2xl font-bold text-stone-900">
              {analytics.completionRate}%
            </div>
            <p className="text-xs text-stone-500 mt-1">
              {analytics.completedActionItems} completed
            </p>
          </div>
        </div>
      ) : null}

      {/* Top speakers talk-time breakdown */}
      {analytics && analytics.topSpeakers.length > 0 && (
        <div className="border border-stone-200 bg-white rounded-2xl p-5 shadow-xs">
          <div className="flex items-center gap-2 mb-3">
            <Users className="h-4 w-4 text-orange-600" />
            <h2 className="font-semibold text-stone-900 text-sm">
              Top Speakers (Talk Time)
            </h2>
          </div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {analytics.topSpeakers.map((sp) => (
              <div
                key={sp.speaker}
                className="rounded-xl bg-stone-50 border border-stone-200/80 px-3 py-2.5"
              >
                <div className="text-sm font-medium text-stone-900 truncate">
                  {sp.speaker}
                </div>
                <div className="text-xs text-stone-500 mt-0.5">
                  {formatHours(Math.round(sp.talkTimeMs / 1000))} · {sp.segmentCount} segments
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Action items filter & list */}
      <div className="border border-stone-200 bg-white rounded-2xl p-5 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-1.5">
            {(["open", "done", "all"] as const).map((status) => (
              <button
                key={status}
                type="button"
                onClick={() => setStatusFilter(status)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium capitalize border transition-colors cursor-pointer ${
                  statusFilter === status
                    ? "bg-orange-600 text-white border-orange-600"
                    : "bg-stone-50 text-stone-600 border-stone-200 hover:bg-stone-100"
                }`}
              >
                {status}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="h-3.5 w-3.5 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter tasks or owners..."
              className="w-full pl-8 pr-3 py-1.5 bg-white border border-stone-200 rounded-lg text-xs text-stone-900 placeholder:text-stone-400 focus:outline-none focus:border-orange-500"
            />
          </div>
        </div>

        {error && (
          <p className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2 mb-3">
            {error}
          </p>
        )}

        {itemsQuery.isLoading ? (
          <div className="space-y-2.5">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-14 rounded-xl" />
            ))}
          </div>
        ) : itemsQuery.isError || analyticsQuery.isError ? (
          <div
            role="alert"
            className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl px-4 py-4 text-center"
          >
            Failed to load workspace action items or analytics. Please try refreshing the page.
          </div>
        ) : items.length === 0 ? (
          <p className="text-sm text-stone-500 py-6 text-center">
            No {statusFilter === "all" ? "" : `${statusFilter} `}action items found.
          </p>
        ) : (
          <div className="divide-y divide-stone-100">
            {items.map((item) => {
              const busy = togglingId === item.id;
              return (
                <div
                  key={item.id}
                  className="py-3 flex items-start justify-between gap-3"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void toggleDone(item.meeting.id, item.id, item.done)
                      }
                      aria-label={item.done ? "Mark as open" : "Mark as done"}
                      className="mt-0.5 text-stone-400 hover:text-orange-600 disabled:opacity-50 cursor-pointer shrink-0"
                    >
                      {busy ? (
                        <Spinner className="h-4 w-4 text-orange-600" />
                      ) : item.done ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                      ) : (
                        <Circle className="h-4 w-4" />
                      )}
                    </button>
                    <div className="min-w-0">
                      <p
                        className={`text-sm font-medium ${
                          item.done
                            ? "line-through text-stone-400"
                            : "text-stone-900"
                        }`}
                      >
                        {item.task}
                      </p>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-stone-500 mt-1">
                        <span>Owner: {item.assignee?.name ?? item.ownerName}</span>
                        {item.deadline && <span>· Due {item.deadline}</span>}
                        <span>·</span>
                        <Link
                          href={`/meeting/${item.meeting.id}`}
                          className="inline-flex items-center gap-1 text-orange-600 hover:text-orange-700 hover:underline font-medium"
                        >
                          {item.meeting.title}
                          <ExternalLink className="h-3 w-3" />
                        </Link>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

export default function ActionItemsPage() {
  return (
    <AppShell>
      <ActionItemsContent />
    </AppShell>
  );
}
