"use client";

import { useState } from "react";
import { apiFetch } from "@/lib/api";
import type { TranscriptSegment } from "@nudge/types";
import { Check, Download, Pencil, Search, X } from "lucide-react";
import { formatTimeMs } from "./types";

interface TranscriptPanelProps {
  meetingId: string;
  meetingTitle: string;
  segments: TranscriptSegment[];
  setSegments: React.Dispatch<React.SetStateAction<TranscriptSegment[]>>;
  interim: TranscriptSegment | null;
  canEdit: boolean;
  hasAudio: boolean;
  onSeekToMs: (ms: number) => void;
  onReload: () => Promise<void>;
}

export function TranscriptPanel({
  meetingId,
  meetingTitle,
  segments,
  setSegments,
  interim,
  canEdit,
  hasAudio,
  onSeekToMs,
  onReload,
}: TranscriptPanelProps) {
  const [transcriptQuery, setTranscriptQuery] = useState("");
  const [speakerFilter, setSpeakerFilter] = useState("all");
  const [editingSegId, setEditingSegId] = useState<string | null>(null);
  const [editingSegText, setEditingSegText] = useState("");
  const [renameFrom, setRenameFrom] = useState("");
  const [renameTo, setRenameTo] = useState("");

  async function saveSegmentEdit(segmentId: string) {
    if (!editingSegText.trim()) return;
    const res = await apiFetch(`/api/meetings/${meetingId}/transcript/segments/${segmentId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: editingSegText.trim() }),
    });
    if (res.ok) {
      setSegments((prev) =>
        prev.map((s) => (s.id === segmentId ? { ...s, text: editingSegText.trim() } : s))
      );
      setEditingSegId(null);
    }
  }

  async function handleRenameSpeaker(e: React.FormEvent) {
    e.preventDefault();
    if (!renameFrom.trim() || !renameTo.trim()) return;
    const res = await apiFetch(`/api/meetings/${meetingId}/transcript/speakers/rename`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ oldSpeaker: renameFrom.trim(), newSpeaker: renameTo.trim() }),
    });
    if (res.ok) {
      setRenameFrom("");
      setRenameTo("");
      await onReload();
    }
  }

  async function exportTranscript(format: "txt" | "json" | "srt" | "vtt") {
    const res = await apiFetch(`/api/meetings/${meetingId}/transcript/export?format=${format}`);
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${meetingTitle || "transcript"}.${format}`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const uniqueSpeakers = Array.from(new Set(segments.map((s) => s.speaker)));
  const filteredSegments = segments.filter((seg) => {
    if (speakerFilter !== "all" && seg.speaker !== speakerFilter) return false;
    if (transcriptQuery.trim()) {
      const q = transcriptQuery.trim().toLowerCase();
      return seg.text.toLowerCase().includes(q) || seg.speaker.toLowerCase().includes(q);
    }
    return true;
  });

  return (
    <div className="border border-stone-200 bg-white rounded-2xl p-5 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <h2 className="font-semibold text-stone-900">Live Transcript</h2>
        {segments.length > 0 && (
          <div className="flex items-center gap-1.5">
            <Download className="h-3.5 w-3.5 text-stone-400" />
            {(["txt", "json", "srt", "vtt"] as const).map((fmt) => (
              <button
                key={fmt}
                onClick={() => void exportTranscript(fmt)}
                className="text-xs font-medium uppercase px-2.5 py-1 rounded-lg bg-stone-100 hover:bg-orange-50 text-stone-700 hover:text-orange-700 border border-stone-200 transition-colors cursor-pointer"
              >
                {fmt}
              </button>
            ))}
          </div>
        )}
      </div>

      {canEdit && uniqueSpeakers.length > 0 && (
        <form
          onSubmit={handleRenameSpeaker}
          className="flex flex-wrap gap-2 mb-4 pb-3 border-b border-stone-200"
        >
          <select
            value={renameFrom}
            onChange={(e) => setRenameFrom(e.target.value)}
            className="px-2.5 py-1.5 bg-white border border-stone-200 rounded-lg text-xs text-stone-900"
          >
            <option value="">Select speaker to rename...</option>
            {uniqueSpeakers.map((sp) => (
              <option key={sp} value={sp}>
                {sp}
              </option>
            ))}
          </select>
          <input
            type="text"
            value={renameTo}
            onChange={(e) => setRenameTo(e.target.value)}
            placeholder="New speaker name"
            className="px-2.5 py-1.5 bg-white border border-stone-200 rounded-lg text-xs text-stone-900 placeholder:text-stone-400"
          />
          <button
            type="submit"
            className="px-3 py-1.5 bg-stone-100 hover:bg-stone-200 text-stone-800 font-medium text-xs rounded-lg cursor-pointer"
          >
            Rename Speaker
          </button>
        </form>
      )}

      {segments.length > 0 && (
        <div className="flex flex-wrap gap-2 mb-4">
          <div className="relative flex-1 min-w-45">
            <Search className="h-3.5 w-3.5 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={transcriptQuery}
              onChange={(e) => setTranscriptQuery(e.target.value)}
              placeholder="Search transcript..."
              className="w-full pl-8 pr-3 py-1.5 bg-white border border-stone-200 rounded-lg text-xs text-stone-900 placeholder:text-stone-400 focus:outline-none focus:border-orange-500"
            />
          </div>
          {uniqueSpeakers.length > 1 && (
            <select
              value={speakerFilter}
              onChange={(e) => setSpeakerFilter(e.target.value)}
              className="px-2.5 py-1.5 bg-white border border-stone-200 rounded-lg text-xs text-stone-900"
            >
              <option value="all">All speakers</option>
              {uniqueSpeakers.map((sp) => (
                <option key={sp} value={sp}>
                  {sp}
                </option>
              ))}
            </select>
          )}
        </div>
      )}

      {segments.length === 0 && !interim ? (
        <p className="text-sm text-stone-500">
          Transcript will stream here in real time during the call.
        </p>
      ) : filteredSegments.length === 0 && !interim ? (
        <p className="text-sm text-stone-500">No transcript segments match your search.</p>
      ) : (
        <div className="space-y-3 text-sm">
          {filteredSegments.map((seg) => (
            <div
              key={seg.id}
              className="group flex items-start justify-between gap-2 p-2.5 rounded-xl hover:bg-stone-50/80 transition-colors"
            >
              <div className="flex-1">
                <div className="flex items-center gap-2">
                  {hasAudio ? (
                    <button
                      type="button"
                      onClick={() => onSeekToMs(seg.startTimeMs)}
                      title="Jump to timestamp"
                      className="text-xs font-mono text-orange-600 hover:text-orange-700 hover:underline cursor-pointer"
                    >
                      {formatTimeMs(seg.startTimeMs)}
                    </button>
                  ) : (
                    <span className="text-xs font-mono text-stone-400">
                      {formatTimeMs(seg.startTimeMs)}
                    </span>
                  )}
                  <span className="font-semibold text-orange-700">{seg.speaker}</span>
                  <span className="text-[11px] text-stone-400 bg-stone-100 px-1.5 py-0.5 rounded">
                    {Math.round(seg.confidence * 100)}%
                  </span>
                </div>
                {editingSegId === seg.id ? (
                  <div className="flex items-center gap-2 mt-1.5">
                    <input
                      value={editingSegText}
                      onChange={(e) => setEditingSegText(e.target.value)}
                      className="flex-1 px-2.5 py-1.5 bg-white border border-stone-300 rounded-lg text-sm text-stone-900"
                    />
                    <button
                      onClick={() => void saveSegmentEdit(seg.id)}
                      className="p-1 text-emerald-600 cursor-pointer"
                    >
                      <Check className="h-4 w-4" />
                    </button>
                    <button
                      onClick={() => setEditingSegId(null)}
                      className="p-1 text-stone-400 cursor-pointer"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                ) : (
                  <p className="text-stone-700 mt-0.5 leading-relaxed">{seg.text}</p>
                )}
              </div>
              {canEdit && editingSegId !== seg.id && (
                <button
                  onClick={() => {
                    setEditingSegId(seg.id);
                    setEditingSegText(seg.text);
                  }}
                  className="opacity-0 group-hover:opacity-100 p-1 text-stone-400 hover:text-stone-900 cursor-pointer"
                  title="Edit segment"
                >
                  <Pencil className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          ))}
          {interim && (
            <div className="p-2.5 rounded-xl bg-orange-50/50 border border-orange-100">
              <span className="font-semibold text-orange-700">{interim.speaker}: </span>
              <span className="text-stone-600 italic">{interim.text}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
