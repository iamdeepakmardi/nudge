"use client";

import { useState } from "react";
import Link from "next/link";
import { apiFetch } from "@/lib/api";
import { ArrowUpRight, Check, Pencil, Trash2, Video, X } from "lucide-react";
import { DashboardMeeting } from "./types";

interface MeetingsListProps {
  meetings: DashboardMeeting[];
  page: number;
  totalPages: number;
  onPageChange: (nextPage: number) => void;
  onReload: () => Promise<void>;
  onDeleteRequest: (meeting: DashboardMeeting) => void;
}

export function MeetingsList({
  meetings,
  page,
  totalPages,
  onPageChange,
  onReload,
  onDeleteRequest,
}: MeetingsListProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState("");

  async function saveRename(meetingId: string) {
    if (!editingTitle.trim()) return;
    const res = await apiFetch(`/api/meetings/${meetingId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: editingTitle.trim() }),
    });
    if (res.ok) {
      setEditingId(null);
      await onReload();
    }
  }

  if (meetings.length === 0) {
    return (
      <div className="border border-dashed border-stone-300 bg-white rounded-2xl p-12 text-center">
        <div className="h-11 w-11 rounded-xl bg-orange-50 border border-orange-200 flex items-center justify-center mx-auto mb-3">
          <Video className="h-5 w-5 text-orange-600" />
        </div>
        <p className="text-sm font-medium text-stone-800">No meetings found</p>
        <p className="text-xs text-stone-500 mt-1">
          Create a meeting above or adjust your search filters to get started.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {meetings.map((m) => (
        <div
          key={m.id}
          className="group border border-stone-200 bg-white hover:border-orange-300 hover:shadow-sm rounded-2xl p-4 transition-all"
        >
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0 flex-1">
              {editingId === m.id ? (
                <div className="flex items-center gap-2">
                  <input
                    value={editingTitle}
                    onChange={(e) => setEditingTitle(e.target.value)}
                    className="px-2.5 py-1 bg-white border border-stone-300 rounded-lg text-sm flex-1 focus:outline-none focus:border-orange-500"
                  />
                  <button
                    onClick={() => void saveRename(m.id)}
                    className="p-1.5 text-emerald-600 hover:bg-emerald-50 rounded-lg cursor-pointer"
                    title="Save"
                  >
                    <Check className="h-4 w-4" />
                  </button>
                  <button
                    onClick={() => setEditingId(null)}
                    className="p-1.5 text-stone-400 hover:bg-stone-100 rounded-lg cursor-pointer"
                    title="Cancel"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              ) : (
                <Link href={`/meeting/${m.id}`} className="block group/link">
                  <div className="flex items-center gap-1.5">
                    <h2 className="font-semibold text-stone-900 truncate group-hover/link:text-orange-600 transition-colors">
                      {m.title}
                    </h2>
                    <ArrowUpRight className="h-3.5 w-3.5 text-stone-300 group-hover/link:text-orange-500 shrink-0 transition-colors" />
                  </div>
                  <p className="text-xs text-stone-500 truncate mt-0.5">{m.meetingUrl}</p>
                </Link>
              )}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span
                className={`inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded-full capitalize border ${
                  m.status === "completed"
                    ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                    : m.status === "processing" || m.status === "recording"
                      ? "bg-amber-50 text-amber-800 border-amber-200"
                      : m.status === "failed"
                        ? "bg-red-50 text-red-700 border-red-200"
                        : "bg-stone-100 text-stone-700 border-stone-200"
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    m.status === "completed"
                      ? "bg-emerald-500"
                      : m.status === "processing" || m.status === "recording"
                        ? "bg-amber-500 animate-pulse"
                        : m.status === "failed"
                          ? "bg-red-500"
                          : "bg-stone-400"
                  }`}
                />
                {m.status}
              </span>
              {(m.userRole === "owner" || m.userRole === "admin") && (
                <>
                  <button
                    onClick={() => {
                      setEditingId(m.id);
                      setEditingTitle(m.title);
                    }}
                    className="p-1.5 text-stone-400 hover:text-stone-900 hover:bg-stone-100 rounded-lg transition-colors cursor-pointer"
                    title="Rename meeting"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    onClick={() => onDeleteRequest(m)}
                    className="p-1.5 text-stone-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                    title="Delete meeting"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      ))}

      {totalPages > 1 && (
        <div className="flex items-center justify-between pt-4 text-xs text-stone-500">
          <span>
            Page {page} of {totalPages}
          </span>
          <div className="flex gap-2">
            <button
              disabled={page <= 1}
              onClick={() => onPageChange(Math.max(1, page - 1))}
              className="px-3 py-1.5 rounded-lg border border-stone-200 bg-white hover:bg-stone-50 text-stone-700 font-medium disabled:opacity-40 cursor-pointer"
            >
              Previous
            </button>
            <button
              disabled={page >= totalPages}
              onClick={() => onPageChange(Math.min(totalPages, page + 1))}
              className="px-3 py-1.5 rounded-lg border border-stone-200 bg-white hover:bg-stone-50 text-stone-700 font-medium disabled:opacity-40 cursor-pointer"
            >
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
