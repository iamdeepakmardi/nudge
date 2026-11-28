"use client";

import { useState } from "react";
import Link from "next/link";
import { AppShell } from "@/components/app-shell";
import { MOCK_MEETINGS } from "@/lib/mock-data";
import { Search, Video } from "lucide-react";

const STATUSES = ["all", "completed", "processing", "scheduled"] as const;

export default function DashboardPage() {
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<(typeof STATUSES)[number]>("all");

  const filtered = MOCK_MEETINGS.filter((m) => {
    const matchesQuery = m.title.toLowerCase().includes(query.toLowerCase());
    const matchesStatus = statusFilter === "all" || m.status === statusFilter;
    return matchesQuery && matchesStatus;
  });

  return (
    <AppShell>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold">Meetings</h1>
          <p className="text-sm text-zinc-400">Your recorded and upcoming calls</p>
        </div>
      </div>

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
        {filtered.map((meeting) => (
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
        {filtered.length === 0 && (
          <p className="text-sm text-zinc-500 py-8 text-center">No meetings match your filter.</p>
        )}
      </div>
    </AppShell>
  );
}
