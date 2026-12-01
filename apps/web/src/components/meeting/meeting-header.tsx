"use client";

import { useRef, useState } from "react";
import { apiFetch } from "@/lib/api";
import { Bot, Mic, MicOff, RefreshCw, Upload } from "lucide-react";
import { MeetingDetail, WorkspaceRole, formatTimeMs } from "./types";

interface MeetingHeaderProps {
  meetingId: string;
  meeting: MeetingDetail;
  role: WorkspaceRole | null;
  canEdit: boolean;
  hasSegments: boolean;
  wsStatus: "connecting" | "connected" | "reconnecting" | "disconnected";
  recording: boolean;
  uploadingRecording: boolean;
  elapsedSec: number;
  startCapture: () => Promise<void>;
  stopCapture: () => void;
  onReload: () => Promise<void>;
  onError: (msg: string | null) => void;
}

export function MeetingHeader({
  meetingId,
  meeting,
  role,
  canEdit,
  hasSegments,
  wsStatus,
  recording,
  uploadingRecording,
  elapsedSec,
  startCapture,
  stopCapture,
  onReload,
  onError,
}: MeetingHeaderProps) {
  const [processing, setProcessing] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [botBusy, setBotBusy] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  async function rerunAnalysis() {
    setAnalyzing(true);
    onError(null);
    try {
      const res = await apiFetch(`/api/meetings/${meetingId}/analyze`, { method: "POST" });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        onError(data.error ?? "AI analysis failed");
        return;
      }
      await onReload();
    } finally {
      setAnalyzing(false);
    }
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setProcessing(true);
    onError(null);
    try {
      const arrayBuffer = await file.arrayBuffer();
      const bytes = new Uint8Array(arrayBuffer);
      let binary = "";
      for (let i = 0; i < bytes.byteLength; i += 0x8000) {
        binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      }
      const audioBase64 = btoa(binary);

      const res = await apiFetch(`/api/meetings/${meetingId}/transcribe`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "upload", audioBase64, filename: file.name }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        onError(data.error ?? "Audio upload failed");
        return;
      }
      await onReload();
    } finally {
      setProcessing(false);
      e.target.value = "";
    }
  }

  async function joinBot() {
    setBotBusy(true);
    onError(null);
    try {
      const res = await apiFetch(`/api/meetings/${meetingId}/bot/join`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        onError(data.error ?? "Failed to launch meeting bot");
      }
      await onReload();
    } finally {
      setBotBusy(false);
    }
  }

  async function leaveBot() {
    setBotBusy(true);
    try {
      await apiFetch(`/api/meetings/${meetingId}/bot/leave`, { method: "POST" });
      await onReload();
    } finally {
      setBotBusy(false);
    }
  }

  const botActive =
    meeting.botStatus === "recording" ||
    meeting.botStatus === "in_call" ||
    meeting.botStatus === "joining";

  return (
    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border border-stone-200 bg-white rounded-2xl p-5 shadow-xs">
      <div>
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="text-2xl font-bold tracking-tight text-stone-900">{meeting.title}</h1>
          <span className="text-xs font-medium px-2.5 py-0.5 rounded-full bg-stone-100 text-stone-700 border border-stone-200 capitalize">
            {meeting.status}
          </span>
          {!canEdit && role === "viewer" && (
            <span className="text-xs font-medium px-2.5 py-0.5 rounded-full bg-stone-100 text-stone-500 border border-stone-200">
              View-only
            </span>
          )}
          {meeting.botStatus && meeting.botStatus !== "idle" && (
            <span className="text-xs font-medium px-2.5 py-0.5 rounded-full bg-orange-50 text-orange-700 border border-orange-200">
              Bot: {meeting.botStatus}
            </span>
          )}
          {meeting.sentimentLabel && (
            <span className="text-xs font-medium px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 capitalize">
              Sentiment: {meeting.sentimentLabel}
              {typeof meeting.sentimentScore === "number"
                ? ` (${Math.round(meeting.sentimentScore * 100)}%)`
                : ""}
            </span>
          )}
        </div>
        <p className="text-xs text-stone-500 mt-1">{meeting.meetingUrl}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-stone-500 mr-1 px-2.5 py-1 rounded-full bg-stone-50 border border-stone-200">
          <span
            className={`h-2 w-2 rounded-full ${
              wsStatus === "connected"
                ? "bg-emerald-500"
                : wsStatus === "reconnecting"
                  ? "bg-amber-500 animate-pulse"
                  : "bg-stone-400"
            }`}
          />
          {wsStatus}
        </span>

        {canEdit && (
          <>
            {botActive ? (
              <button
                onClick={() => void leaveBot()}
                disabled={botBusy}
                className="inline-flex items-center gap-2 bg-red-600 hover:bg-red-700 text-white text-sm font-medium px-3.5 py-2 rounded-lg shadow-xs transition-colors cursor-pointer"
              >
                <Bot className="h-4 w-4" /> Leave Call
              </button>
            ) : (
              <button
                onClick={() => void joinBot()}
                disabled={botBusy}
                className="inline-flex items-center gap-2 bg-white hover:bg-orange-50 text-stone-700 hover:text-orange-700 border border-stone-200 hover:border-orange-200 text-sm font-medium px-3.5 py-2 rounded-lg shadow-2xs transition-colors cursor-pointer"
              >
                <Bot className="h-4 w-4 text-orange-600" />
                {botBusy ? "Joining..." : "Send Bot"}
              </button>
            )}

            {recording ? (
              <button
                onClick={stopCapture}
                className="inline-flex items-center gap-2 bg-red-600 hover:bg-red-700 text-white text-sm font-medium px-3.5 py-2 rounded-lg animate-pulse cursor-pointer"
              >
                <MicOff className="h-4 w-4" /> Stop Mic ({formatTimeMs(elapsedSec * 1000)})
              </button>
            ) : (
              <button
                onClick={() => void startCapture()}
                disabled={uploadingRecording}
                className="inline-flex items-center gap-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-sm font-medium px-3.5 py-2 rounded-lg shadow-xs transition-colors cursor-pointer"
              >
                <Mic className="h-4 w-4" /> {uploadingRecording ? "Saving..." : "Live Mic"}
              </button>
            )}

            <input
              ref={fileInputRef}
              type="file"
              accept="audio/*,video/*"
              onChange={handleFileUpload}
              className="hidden"
            />
            <button
              onClick={() => fileInputRef.current?.click()}
              disabled={processing}
              className="inline-flex items-center gap-2 bg-orange-600 hover:bg-orange-700 disabled:opacity-50 text-white text-sm font-medium px-3.5 py-2 rounded-lg shadow-xs transition-colors cursor-pointer"
            >
              <Upload className="h-4 w-4" /> {processing ? "Transcribing..." : "Upload Audio"}
            </button>
            {hasSegments && (
              <button
                onClick={() => void rerunAnalysis()}
                disabled={analyzing}
                className="inline-flex items-center gap-2 bg-white hover:bg-stone-50 disabled:opacity-50 text-stone-700 border border-stone-200 text-sm font-medium px-3.5 py-2 rounded-lg shadow-2xs transition-colors cursor-pointer"
              >
                <RefreshCw className={`h-4 w-4 ${analyzing ? "animate-spin" : ""}`} />
                {analyzing ? "Analyzing..." : "Re-run AI"}
              </button>
            )}
            {meeting.status === "failed" && hasSegments && (
              <button
                onClick={() => void rerunAnalysis()}
                disabled={analyzing || processing}
                className="inline-flex items-center gap-2 bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-white text-sm font-medium px-3.5 py-2 rounded-lg shadow-xs transition-colors cursor-pointer"
              >
                <RefreshCw className="h-4 w-4" />
                Retry AI Analysis
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
