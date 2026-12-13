"use client";

import { useEffect, useRef, useState } from "react";
import { useRenameSpeaker, useUpdateTranscriptSegment } from "../hooks/use-meetings";
import { ApiError } from "@/lib/api/client";
import { meetingsApi } from "../api";
import type { TranscriptSegment } from "@motivecho/types";
import { Check, Download, Pencil, Search, X } from "lucide-react";
import { Skeleton, Spinner } from "@/components/ui/ui";
import { formatTimeMs } from "../types";

interface TranscriptPanelProps {
  meetingId: string;
  meetingTitle: string;
  segments: TranscriptSegment[];
  isLoading?: boolean;
  interim: TranscriptSegment | null;
  canEdit: boolean;
  hasAudio: boolean;
  currentTimeMs?: number;
  isPlaying?: boolean;
  onSeekToMs: (ms: number) => void;
}

export function TranscriptPanel({
  meetingId,
  meetingTitle,
  segments,
  isLoading = false,
  interim,
  canEdit,
  hasAudio,
  currentTimeMs = 0,
  isPlaying = false,
  onSeekToMs,
}: TranscriptPanelProps) {
  const [transcriptQuery, setTranscriptQuery] = useState("");
  const [speakerFilter, setSpeakerFilter] = useState("all");
  const [editingSegId, setEditingSegId] = useState<string | null>(null);
  const [editingSegText, setEditingSegText] = useState("");
  const [renameFrom, setRenameFrom] = useState("");
  const [renameTo, setRenameTo] = useState("");
  const [exportingFormat, setExportingFormat] = useState<string | null>(null);
  const [panelError, setPanelError] = useState<string | null>(null);
  const [autoScroll, setAutoScroll] = useState(true);
  const activeSegmentRef = useRef<HTMLDivElement | null>(null);

  const updateSegmentMutation = useUpdateTranscriptSegment(meetingId);
  const renameSpeakerMutation = useRenameSpeaker(meetingId);
  const savingSeg = updateSegmentMutation.isPending;
  const renamingSpeaker = renameSpeakerMutation.isPending;

  async function saveSegmentEdit(segmentId: string) {
    if (!editingSegText.trim()) return;
    setPanelError(null);
    try {
      await updateSegmentMutation.mutateAsync({ segmentId, text: editingSegText.trim() });
      setEditingSegId(null);
    } catch (err) {
      setPanelError(err instanceof ApiError ? err.message : "Failed to update transcript segment.");
    }
  }

  async function handleRenameSpeaker(e: React.FormEvent) {
    e.preventDefault();
    if (!renameFrom.trim() || !renameTo.trim()) return;
    setPanelError(null);
    try {
      await renameSpeakerMutation.mutateAsync({
        oldSpeaker: renameFrom.trim(),
        newSpeaker: renameTo.trim(),
      });
      setRenameFrom("");
      setRenameTo("");
    } catch (err) {
      setPanelError(err instanceof ApiError ? err.message : "Failed to rename speaker.");
    }
  }

  async function exportTranscript(format: "txt" | "json" | "srt" | "vtt") {
    setPanelError(null);
    setExportingFormat(format);
    try {
      const blob = await meetingsApi.exportTranscriptBlob(meetingId, format);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${meetingTitle || "transcript"}.${format}`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setPanelError(err instanceof ApiError ? err.message : `Failed to export ${format.toUpperCase()}.`);
    } finally {
      setExportingFormat(null);
    }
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

  const activeSegmentId =
    hasAudio && (isPlaying || currentTimeMs > 0)
      ? (filteredSegments.find((seg, idx) => {
          const next = filteredSegments[idx + 1];
          const upperBound =
            seg.endTimeMs > seg.startTimeMs
              ? seg.endTimeMs
              : next
                ? next.startTimeMs
                : Number.MAX_SAFE_INTEGER;
          return currentTimeMs >= seg.startTimeMs && currentTimeMs <= upperBound;
        })?.id ?? null)
      : null;

  useEffect(() => {
    if (!autoScroll || !isPlaying || !activeSegmentId) return;
    activeSegmentRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [activeSegmentId, autoScroll, isPlaying]);

  return (
    <div className="border border-stone-200 bg-white rounded-2xl p-5 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <h2 className="font-semibold text-stone-900">Live Transcript</h2>
        <div className="flex flex-wrap items-center gap-2">
          {hasAudio && segments.length > 0 && (
            <button
              type="button"
              onClick={() => setAutoScroll((v) => !v)}
              className={`text-xs font-medium px-2.5 py-1 rounded-lg border transition-colors cursor-pointer ${
                autoScroll
                  ? "bg-orange-50 text-orange-700 border-orange-200"
                  : "bg-stone-50 text-stone-600 border-stone-200 hover:bg-stone-100"
              }`}
            >
              Auto-scroll {autoScroll ? "ON" : "OFF"}
            </button>
          )}
          {segments.length > 0 && (
            <div className="flex items-center gap-1.5">
              <Download className="h-3.5 w-3.5 text-stone-400" />
              {(["txt", "json", "srt", "vtt"] as const).map((fmt) => (
                <button
                  key={fmt}
                  onClick={() => void exportTranscript(fmt)}
                  disabled={exportingFormat !== null}
                  className="inline-flex items-center gap-1 text-xs font-medium uppercase px-2.5 py-1 rounded-lg bg-stone-100 hover:bg-orange-50 disabled:opacity-50 text-stone-700 hover:text-orange-700 border border-stone-200 transition-colors cursor-pointer"
                >
                  {exportingFormat === fmt && <Spinner className="h-3 w-3" />}
                  {fmt}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {panelError && (
        <p role="alert" className="mb-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
          {panelError}
        </p>
      )}

      {canEdit && uniqueSpeakers.length > 0 && (
        <form
          onSubmit={handleRenameSpeaker}
          className="flex flex-wrap gap-2 mb-4 pb-3 border-b border-stone-200"
        >
          <select
            aria-label="Select speaker to rename"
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
            aria-label="New speaker name"
            value={renameTo}
            onChange={(e) => setRenameTo(e.target.value)}
            placeholder="New speaker name"
            className="px-2.5 py-1.5 bg-white border border-stone-200 rounded-lg text-xs text-stone-900 placeholder:text-stone-400"
          />
          <button
            type="submit"
            disabled={renamingSpeaker || !renameFrom.trim() || !renameTo.trim()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-stone-100 hover:bg-stone-200 disabled:opacity-50 text-stone-800 font-medium text-xs rounded-lg cursor-pointer"
          >
            {renamingSpeaker && <Spinner className="h-3 w-3" />}
            {renamingSpeaker ? "Renaming..." : "Rename Speaker"}
          </button>
        </form>
      )}

      {segments.length > 0 && (
        <div className="flex flex-wrap gap-2 mb-4">
          <div className="relative flex-1 min-w-45">
            <Search className="h-3.5 w-3.5 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              aria-label="Search transcript"
              value={transcriptQuery}
              onChange={(e) => setTranscriptQuery(e.target.value)}
              placeholder="Search transcript..."
              className="w-full pl-8 pr-3 py-1.5 bg-white border border-stone-200 rounded-lg text-xs text-stone-900 placeholder:text-stone-400 focus:outline-none focus:border-orange-500"
            />
          </div>
          {uniqueSpeakers.length > 1 && (
            <select
              aria-label="Filter by speaker"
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

      {isLoading ? (
        <div className="space-y-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="space-y-1.5 p-2.5">
              <Skeleton className="h-3 w-32" />
              <Skeleton className="h-4 w-full" />
            </div>
          ))}
        </div>
      ) : segments.length === 0 && !interim ? (
        <p className="text-sm text-stone-500">
          Transcript will stream here in real time during the call.
        </p>
      ) : filteredSegments.length === 0 && !interim ? (
        <p className="text-sm text-stone-500">No transcript segments match your search.</p>
      ) : (
        <div className="space-y-3 text-sm">
          {filteredSegments.map((seg) => {
            const isActive = seg.id === activeSegmentId;
            return (
              <div
                key={seg.id}
                ref={isActive ? activeSegmentRef : null}
                className={`group flex items-start justify-between gap-2 p-2.5 rounded-xl border transition-colors ${
                  isActive
                    ? "bg-orange-50/80 border-orange-200"
                    : "border-transparent hover:bg-stone-50/80"
                }`}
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
                  {isActive && (
                    <span className="text-[10px] font-semibold uppercase tracking-wide text-orange-700 bg-orange-100 px-1.5 py-0.5 rounded">
                      Playing
                    </span>
                  )}
                </div>
                {editingSegId === seg.id ? (
                  <div className="flex items-center gap-2 mt-1.5">
                    <input
                      value={editingSegText}
                      onChange={(e) => setEditingSegText(e.target.value)}
                      disabled={savingSeg}
                      className="flex-1 px-2.5 py-1.5 bg-white border border-stone-300 rounded-lg text-sm text-stone-900 disabled:opacity-50"
                    />
                    <button
                      onClick={() => void saveSegmentEdit(seg.id)}
                      disabled={savingSeg}
                      className="p-1 text-emerald-600 disabled:opacity-50 cursor-pointer"
                    >
                      {savingSeg ? <Spinner className="h-4 w-4" /> : <Check className="h-4 w-4" />}
                    </button>
                    <button
                      onClick={() => setEditingSegId(null)}
                      disabled={savingSeg}
                      className="p-1 text-stone-400 disabled:opacity-50 cursor-pointer"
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
            );
          })}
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
