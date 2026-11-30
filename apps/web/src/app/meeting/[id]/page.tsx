"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { AppShell } from "@/components/app-shell";
import { useWorkspace } from "@/components/workspace-context";
import { WS_URL, apiFetch } from "@/lib/api";
import { useLiveAudioCapture } from "@/lib/use-live-audio";
import type { TranscriptSegment } from "@nudge/types";
import {
  ArrowLeft,
  Bot,
  Check,
  CheckCircle2,
  Circle,
  Download,
  Mic,
  MicOff,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  Users,
  X,
} from "lucide-react";

interface ActionItem {
  id: string;
  assigneeId?: string | null;
  assignee?: { id: string; name: string; email: string } | null;
  ownerName: string;
  task: string;
  deadline: string | null;
  done: boolean;
}

interface MeetingDetail {
  id: string;
  workspaceId: string;
  title: string;
  meetingUrl: string;
  status: string;
  aiSummary: string | null;
  decisions?: string[];
  sentimentScore?: number | null;
  sentimentLabel?: string | null;
  recordingUrl?: string | null;
  botId?: string | null;
  botStatus?: string | null;
  participants: { id: string; name: string; talkPct: number }[];
  actionItems: ActionItem[];
}

function formatTimeMs(ms: number): string {
  const totalSec = Math.floor(ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

type WorkspaceRole = "owner" | "admin" | "member" | "viewer";

function MeetingDetailContent() {
  const { id } = useParams<{ id: string }>();
  const { workspaces } = useWorkspace();
  const [meeting, setMeeting] = useState<MeetingDetail | null>(null);
  const [role, setRole] = useState<WorkspaceRole | null>(null);
  const [segments, setSegments] = useState<TranscriptSegment[]>([]);
  const [interim, setInterim] = useState<TranscriptSegment | null>(null);
  const [loading, setLoading] = useState(true);
  const [processing, setProcessing] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [botBusy, setBotBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [audioObjectUrl, setAudioObjectUrl] = useState<string | null>(null);
  const [wsStatus, setWsStatus] = useState<
    "connecting" | "connected" | "reconnecting" | "disconnected"
  >("connecting");

  // Transcript search & filter
  const [transcriptQuery, setTranscriptQuery] = useState("");
  const [speakerFilter, setSpeakerFilter] = useState("all");

  // Segment editing & speaker renaming
  const [editingSegId, setEditingSegId] = useState<string | null>(null);
  const [editingSegText, setEditingSegText] = useState("");
  const [renameFrom, setRenameFrom] = useState("");
  const [renameTo, setRenameTo] = useState("");

  // Action item CRUD
  const [newTask, setNewTask] = useState("");
  const [newAssigneeId, setNewAssigneeId] = useState("");
  const [newOwner, setNewOwner] = useState("");
  const [newDeadline, setNewDeadline] = useState("");
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [editItemTask, setEditItemTask] = useState("");
  const [editItemAssigneeId, setEditItemAssigneeId] = useState("");
  const [editItemOwner, setEditItemOwner] = useState("");
  const [editItemDeadline, setEditItemDeadline] = useState("");

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const loadMeeting = useCallback(async () => {
    if (!id) return;
    const [meetingRes, transcriptRes] = await Promise.all([
      apiFetch(`/api/meetings/${id}`),
      apiFetch(`/api/meetings/${id}/transcript`),
    ]);

    if (meetingRes.ok) {
      const data = await meetingRes.json();
      setMeeting(data?.meeting ?? null);
      setRole(data?.role ?? null);
    }
    if (transcriptRes.ok) {
      const tData = await transcriptRes.json();
      if (Array.isArray(tData?.segments)) {
        setSegments(tData.segments);
      }
    }
    setLoading(false);
  }, [id]);

  // Load authenticated recording blob for <audio> playback
  useEffect(() => {
    if (!id || !meeting?.recordingUrl) return;
    let active = true;
    let objUrl: string | null = null;
    apiFetch(`/api/meetings/${id}/recording`)
      .then((res) => (res.ok ? res.blob() : null))
      .then((blob) => {
        if (!active || !blob) return;
        objUrl = URL.createObjectURL(blob);
        setAudioObjectUrl(objUrl);
      })
      .catch(() => {});
    return () => {
      active = false;
      if (objUrl) URL.revokeObjectURL(objUrl);
    };
  }, [id, meeting?.recordingUrl]);

  const handleLiveSegment = useCallback((segment: TranscriptSegment) => {
    if (segment.isFinal) {
      setSegments((prev) =>
        prev.some((s) => s.id === segment.id) ? prev : [...prev, segment]
      );
      setInterim(null);
    } else {
      setInterim(segment);
    }
  }, []);

  const { recording, uploadingRecording, elapsedSec, micError, startCapture, stopCapture } = useLiveAudioCapture(
    id,
    handleLiveSegment,
    () => {
      setTimeout(() => void loadMeeting(), 1200);
    }
  );

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadMeeting().catch(() => setLoading(false));
  }, [loadMeeting]);

  useEffect(() => {
    if (!id) return;
    const token = localStorage.getItem("nudge_token");
    if (!token) return;

    let ws: WebSocket | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let closed = false;

    function connectWs() {
      ws = new WebSocket(`${WS_URL}?meetingId=${id}&token=${encodeURIComponent(token!)}`);
      ws.onopen = () => setWsStatus("connected");
      ws.onmessage = (event) => {
        let msg: { type?: string; payload?: unknown };
        try {
          msg = JSON.parse(event.data) as { type?: string; payload?: unknown };
        } catch {
          return;
        }
        if (msg.type === "ai.complete" || msg.type === "bot.status" || msg.type === "ai.failed") {
          void loadMeeting();
          return;
        }
        if (msg.type === "transcript.chunk" && msg.payload) {
          handleLiveSegment(msg.payload as TranscriptSegment);
        }
      };
      ws.onerror = () => setWsStatus("reconnecting");
      ws.onclose = () => {
        if (!closed) {
          setWsStatus("reconnecting");
          timer = setTimeout(connectWs, 2000);
        } else {
          setWsStatus("disconnected");
        }
      };
    }

    connectWs();
    return () => {
      closed = true;
      if (timer) clearTimeout(timer);
      ws?.close();
    };
  }, [id, loadMeeting, handleLiveSegment]);

  async function runDemoTranscribe() {
    if (!id) return;
    setProcessing(true);
    setError(null);
    try {
      const res = await apiFetch(`/api/meetings/${id}/transcribe`, { method: "POST" });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error ?? "Transcription failed");
        return;
      }
      await loadMeeting();
    } finally {
      setProcessing(false);
    }
  }

  async function rerunAnalysis() {
    if (!id) return;
    setAnalyzing(true);
    setError(null);
    try {
      const res = await apiFetch(`/api/meetings/${id}/analyze`, { method: "POST" });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error ?? "AI analysis failed");
        return;
      }
      await loadMeeting();
    } finally {
      setAnalyzing(false);
    }
  }

  function seekToMs(ms: number) {
    const audio = audioRef.current;
    if (!audio) return;
    audio.currentTime = Math.max(0, ms / 1000);
    void audio.play().catch(() => {});
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !id) return;
    setProcessing(true);
    setError(null);
    try {
      const arrayBuffer = await file.arrayBuffer();
      const bytes = new Uint8Array(arrayBuffer);
      let binary = "";
      for (let i = 0; i < bytes.byteLength; i += 0x8000) {
        binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      }
      const audioBase64 = btoa(binary);

      const res = await apiFetch(`/api/meetings/${id}/transcribe`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ audioBase64, filename: file.name }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error ?? "Audio upload failed");
        return;
      }
      await loadMeeting();
    } finally {
      setProcessing(false);
      e.target.value = "";
    }
  }

  async function joinBot() {
    if (!id) return;
    setBotBusy(true);
    setError(null);
    try {
      const res = await apiFetch(`/api/meetings/${id}/bot/join`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error ?? "Failed to launch meeting bot");
      }
      await loadMeeting();
    } finally {
      setBotBusy(false);
    }
  }

  async function leaveBot() {
    if (!id) return;
    setBotBusy(true);
    try {
      await apiFetch(`/api/meetings/${id}/bot/leave`, { method: "POST" });
      await loadMeeting();
    } finally {
      setBotBusy(false);
    }
  }

  async function saveSegmentEdit(segmentId: string) {
    if (!id || !editingSegText.trim()) return;
    const res = await apiFetch(`/api/meetings/${id}/transcript/segments/${segmentId}`, {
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
    if (!id || !renameFrom.trim() || !renameTo.trim()) return;
    const res = await apiFetch(`/api/meetings/${id}/transcript/speakers/rename`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ oldSpeaker: renameFrom.trim(), newSpeaker: renameTo.trim() }),
    });
    if (res.ok) {
      setRenameFrom("");
      setRenameTo("");
      await loadMeeting();
    }
  }

  async function exportTranscript(format: "txt" | "json" | "srt" | "vtt") {
    if (!id) return;
    const res = await apiFetch(`/api/meetings/${id}/transcript/export?format=${format}`);
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${meeting?.title ?? "transcript"}.${format}`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const meetingWorkspace = workspaces.find((w) => w.id === meeting?.workspaceId);
  const workspacePeople = meetingWorkspace
    ? [
        meetingWorkspace.owner,
        ...meetingWorkspace.members
          .map((m) => m.user)
          .filter((u) => u.id !== meetingWorkspace.owner.id),
      ]
    : [];

  async function createActionItem(e: React.FormEvent) {
    e.preventDefault();
    if (!id || !newTask.trim()) return;
    const selectedPerson = workspacePeople.find((p) => p.id === newAssigneeId);
    const res = await apiFetch(`/api/meetings/${id}/action-items`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        task: newTask.trim(),
        assigneeId: newAssigneeId || null,
        ownerName: selectedPerson?.name ?? (newOwner.trim() || "Unassigned"),
        deadline: newDeadline.trim() || undefined,
      }),
    });
    if (res.ok) {
      setNewTask("");
      setNewAssigneeId("");
      setNewOwner("");
      setNewDeadline("");
      await loadMeeting();
    }
  }

  async function toggleActionItem(itemId: string, done: boolean) {
    if (!id) return;
    await apiFetch(`/api/meetings/${id}/action-items/${itemId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ done: !done }),
    });
    await loadMeeting();
  }

  async function saveActionItemEdit(itemId: string) {
    if (!id || !editItemTask.trim()) return;
    const selectedPerson = workspacePeople.find((p) => p.id === editItemAssigneeId);
    const res = await apiFetch(`/api/meetings/${id}/action-items/${itemId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        task: editItemTask.trim(),
        assigneeId: editItemAssigneeId || null,
        ownerName: selectedPerson?.name ?? (editItemOwner.trim() || "Unassigned"),
        deadline: editItemDeadline.trim() || null,
      }),
    });
    if (res.ok) {
      setEditingItemId(null);
      await loadMeeting();
    }
  }

  async function deleteActionItem(itemId: string) {
    if (!id) return;
    await apiFetch(`/api/meetings/${id}/action-items/${itemId}`, { method: "DELETE" });
    await loadMeeting();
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
  const canEdit = role !== null && role !== "viewer";

  return (
    <>
      <Link
        href="/dashboard"
        className="inline-flex items-center gap-1.5 text-sm text-zinc-400 hover:text-white mb-4"
      >
        <ArrowLeft className="h-4 w-4" /> Back to meetings
      </Link>

      {loading ? (
        <p className="text-sm text-zinc-400">Loading meeting...</p>
      ) : !meeting ? (
        <p className="text-sm text-red-400">Meeting not found.</p>
      ) : (
        <div className="space-y-6">
          {/* Header & Controls */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border border-zinc-800 bg-zinc-900/50 rounded-xl p-5">
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="text-2xl font-bold">{meeting.title}</h1>
                <span className="text-xs px-2.5 py-0.5 rounded-full bg-zinc-800 text-zinc-300 capitalize">
                  {meeting.status}
                </span>
                {!canEdit && role === "viewer" && (
                  <span className="text-xs px-2.5 py-0.5 rounded-full bg-zinc-800/80 text-zinc-400 border border-zinc-700">
                    View-only
                  </span>
                )}
                {meeting.botStatus && meeting.botStatus !== "idle" && (
                  <span className="text-xs px-2.5 py-0.5 rounded-full bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">
                    Bot: {meeting.botStatus}
                  </span>
                )}
                {meeting.sentimentLabel && (
                  <span className="text-xs px-2.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-300 border border-emerald-500/20 capitalize">
                    Sentiment: {meeting.sentimentLabel}
                    {typeof meeting.sentimentScore === "number"
                      ? ` (${Math.round(meeting.sentimentScore * 100)}%)`
                      : ""}
                  </span>
                )}
              </div>
              <p className="text-xs text-zinc-500 mt-1">{meeting.meetingUrl}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs text-zinc-400 mr-1">
                <span
                  className={`h-2 w-2 rounded-full ${
                    wsStatus === "connected"
                      ? "bg-emerald-400"
                      : wsStatus === "reconnecting"
                        ? "bg-amber-400 animate-pulse"
                        : "bg-zinc-500"
                  }`}
                />
                {wsStatus}
              </span>

              {canEdit && (
                <>
                  {meeting.botStatus === "recording" || meeting.botStatus === "in_call" || meeting.botStatus === "joining" ? (
                    <button
                      onClick={() => void leaveBot()}
                      disabled={botBusy}
                      className="inline-flex items-center gap-2 bg-red-600/80 hover:bg-red-500 text-white text-sm font-medium px-3.5 py-2 rounded-md"
                    >
                      <Bot className="h-4 w-4" /> Leave Call
                    </button>
                  ) : (
                    <button
                      onClick={() => void joinBot()}
                      disabled={botBusy}
                      className="inline-flex items-center gap-2 bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-sm font-medium px-3.5 py-2 rounded-md"
                    >
                      <Bot className="h-4 w-4 text-indigo-400" />
                      {botBusy ? "Joining..." : "Send Bot"}
                    </button>
                  )}

                  {recording ? (
                    <button
                      onClick={stopCapture}
                      className="inline-flex items-center gap-2 bg-red-600 hover:bg-red-500 text-white text-sm font-medium px-3.5 py-2 rounded-md animate-pulse"
                    >
                      <MicOff className="h-4 w-4" /> Stop Mic ({formatTimeMs(elapsedSec * 1000)})
                    </button>
                  ) : (
                    <button
                      onClick={() => void startCapture()}
                      disabled={uploadingRecording}
                      className="inline-flex items-center gap-2 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-sm font-medium px-3.5 py-2 rounded-md"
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
                    className="inline-flex items-center gap-2 bg-zinc-800 hover:bg-zinc-700 disabled:opacity-50 text-zinc-100 text-sm font-medium px-3.5 py-2 rounded-md"
                  >
                    <Upload className="h-4 w-4" /> Upload Audio
                  </button>
                  <button
                    onClick={runDemoTranscribe}
                    disabled={processing}
                    className="inline-flex items-center gap-2 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-sm font-medium px-3.5 py-2 rounded-md"
                  >
                    <Play className="h-4 w-4" />
                    {processing ? "Processing..." : "Run Demo"}
                  </button>
                  {segments.length > 0 && (
                    <button
                      onClick={() => void rerunAnalysis()}
                      disabled={analyzing}
                      className="inline-flex items-center gap-2 bg-zinc-800 hover:bg-zinc-700 disabled:opacity-50 text-zinc-100 text-sm font-medium px-3.5 py-2 rounded-md"
                    >
                      <RefreshCw className={`h-4 w-4 ${analyzing ? "animate-spin" : ""}`} />
                      {analyzing ? "Analyzing..." : "Re-run AI"}
                    </button>
                  )}
                  {meeting.status === "failed" && (
                    <button
                      onClick={() => void (segments.length > 0 ? rerunAnalysis() : runDemoTranscribe())}
                      disabled={analyzing || processing}
                      className="inline-flex items-center gap-2 bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white text-sm font-medium px-3.5 py-2 rounded-md"
                    >
                      <RefreshCw className="h-4 w-4" />
                      Retry Failed Meeting
                    </button>
                  )}
                </>
              )}
            </div>
          </div>

          {(error || micError) && (
            <div className="border border-red-500/30 bg-red-500/10 text-red-300 text-sm rounded-lg px-4 py-3">
              {error ?? micError}
            </div>
          )}

          {/* Audio Player */}
          {audioObjectUrl && (
            <div className="border border-zinc-800 bg-zinc-900/50 rounded-xl p-4">
              <p className="text-xs font-medium text-zinc-400 mb-2">Meeting Recording Playback</p>
              <audio ref={audioRef} controls src={audioObjectUrl} className="w-full" />
            </div>
          )}

          <div className="grid lg:grid-cols-3 gap-6">
            {/* Summary, Decisions & Action Items */}
            <div className="lg:col-span-2 space-y-6">
              <div className="border border-zinc-800 bg-zinc-900/50 rounded-xl p-5">
                <h2 className="font-semibold mb-3">AI Executive Summary</h2>
                {meeting.aiSummary ? (
                  <p className="text-sm text-zinc-300 whitespace-pre-line leading-relaxed">
                    {meeting.aiSummary}
                  </p>
                ) : (
                  <p className="text-sm text-zinc-500">
                    No summary yet. Send the bot, record live mic, upload audio, or run demo transcription.
                  </p>
                )}
              </div>

              {meeting.decisions && meeting.decisions.length > 0 && (
                <div className="border border-zinc-800 bg-zinc-900/50 rounded-xl p-5">
                  <h2 className="font-semibold mb-3">Key Decisions</h2>
                  <ul className="space-y-2 text-sm text-zinc-300 list-disc pl-5">
                    {meeting.decisions.map((d, idx) => (
                      <li key={idx}>{d}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Action Items Full CRUD */}
              <div className="border border-zinc-800 bg-zinc-900/50 rounded-xl p-5">
                <h2 className="font-semibold mb-3">Action Items</h2>

                {canEdit && (
                  <form onSubmit={createActionItem} className="grid sm:grid-cols-4 gap-2 mb-4">
                    <input
                      type="text"
                      required
                      value={newTask}
                      onChange={(e) => setNewTask(e.target.value)}
                      placeholder="New action item..."
                      className="sm:col-span-2 px-3 py-1.5 bg-zinc-950 border border-zinc-800 rounded text-sm"
                    />
                    {workspacePeople.length > 0 ? (
                      <select
                        value={newAssigneeId}
                        onChange={(e) => {
                          setNewAssigneeId(e.target.value);
                          const person = workspacePeople.find((p) => p.id === e.target.value);
                          if (person) setNewOwner(person.name);
                        }}
                        className="px-3 py-1.5 bg-zinc-950 border border-zinc-800 rounded text-sm"
                      >
                        <option value="">Unassigned</option>
                        {workspacePeople.map((person) => (
                          <option key={person.id} value={person.id}>
                            {person.name}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        type="text"
                        value={newOwner}
                        onChange={(e) => setNewOwner(e.target.value)}
                        placeholder="Owner"
                        className="px-3 py-1.5 bg-zinc-950 border border-zinc-800 rounded text-sm"
                      />
                    )}
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={newDeadline}
                        onChange={(e) => setNewDeadline(e.target.value)}
                        placeholder="Deadline"
                        className="w-full px-3 py-1.5 bg-zinc-950 border border-zinc-800 rounded text-sm"
                      />
                      <button
                        type="submit"
                        className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded text-sm shrink-0"
                        title="Add action item"
                      >
                        <Plus className="h-4 w-4" />
                      </button>
                    </div>
                  </form>
                )}

                {meeting.actionItems.length === 0 ? (
                  <p className="text-sm text-zinc-500">No action items extracted yet.</p>
                ) : (
                  <div className="space-y-2">
                    {meeting.actionItems.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-start gap-3 p-2.5 rounded-lg bg-zinc-950/60 border border-zinc-800/70"
                      >
                        {canEdit ? (
                          <button
                            onClick={() => void toggleActionItem(item.id, item.done)}
                            className="mt-0.5 text-indigo-400"
                          >
                            {item.done ? (
                              <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                            ) : (
                              <Circle className="h-4 w-4" />
                            )}
                          </button>
                        ) : (
                          <span className="mt-0.5 text-indigo-400">
                            {item.done ? (
                              <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                            ) : (
                              <Circle className="h-4 w-4" />
                            )}
                          </span>
                        )}

                        {editingItemId === item.id ? (
                          <div className="flex-1 grid sm:grid-cols-3 gap-2">
                            <input
                              value={editItemTask}
                              onChange={(e) => setEditItemTask(e.target.value)}
                              className="sm:col-span-3 px-2 py-1 bg-zinc-900 border border-zinc-700 rounded text-sm"
                            />
                            {workspacePeople.length > 0 ? (
                              <select
                                value={editItemAssigneeId}
                                onChange={(e) => {
                                  setEditItemAssigneeId(e.target.value);
                                  const person = workspacePeople.find((p) => p.id === e.target.value);
                                  if (person) setEditItemOwner(person.name);
                                }}
                                className="px-2 py-1 bg-zinc-900 border border-zinc-700 rounded text-xs"
                              >
                                <option value="">Unassigned</option>
                                {workspacePeople.map((person) => (
                                  <option key={person.id} value={person.id}>
                                    {person.name}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <input
                                value={editItemOwner}
                                onChange={(e) => setEditItemOwner(e.target.value)}
                                placeholder="Owner"
                                className="px-2 py-1 bg-zinc-900 border border-zinc-700 rounded text-xs"
                              />
                            )}
                            <input
                              value={editItemDeadline}
                              onChange={(e) => setEditItemDeadline(e.target.value)}
                              placeholder="Deadline"
                              className="px-2 py-1 bg-zinc-900 border border-zinc-700 rounded text-xs"
                            />
                            <div className="flex gap-1">
                              <button
                                onClick={() => void saveActionItemEdit(item.id)}
                                className="px-2 py-1 bg-emerald-600 text-white rounded text-xs"
                              >
                                Save
                              </button>
                              <button
                                onClick={() => setEditingItemId(null)}
                                className="px-2 py-1 bg-zinc-800 text-zinc-300 rounded text-xs"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex-1 text-sm">
                            <p className={item.done ? "line-through text-zinc-500" : "text-zinc-200"}>
                              {item.task}
                            </p>
                            <p className="text-xs text-zinc-500 mt-0.5">
                              {item.assignee?.name ?? item.ownerName}{" "}
                              {item.deadline ? `· Due ${item.deadline}` : ""}
                            </p>
                          </div>
                        )}

                        {canEdit && editingItemId !== item.id && (
                          <div className="flex items-center gap-1">
                            <button
                              onClick={() => {
                                setEditingItemId(item.id);
                                setEditItemTask(item.task);
                                setEditItemAssigneeId(item.assigneeId ?? "");
                                setEditItemOwner(item.ownerName);
                                setEditItemDeadline(item.deadline ?? "");
                              }}
                              className="p-1 text-zinc-400 hover:text-white"
                              title="Edit"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              onClick={() => void deleteActionItem(item.id)}
                              className="p-1 text-zinc-400 hover:text-red-400"
                              title="Delete"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Transcript with Timestamps, Confidence, Editing, Speaker Rename & Export */}
              <div className="border border-zinc-800 bg-zinc-900/50 rounded-xl p-5">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                  <h2 className="font-semibold">Live Transcript</h2>
                  {segments.length > 0 && (
                    <div className="flex items-center gap-1.5">
                      <Download className="h-3.5 w-3.5 text-zinc-400" />
                      {(["txt", "json", "srt", "vtt"] as const).map((fmt) => (
                        <button
                          key={fmt}
                          onClick={() => void exportTranscript(fmt)}
                          className="text-xs uppercase px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300"
                        >
                          {fmt}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {canEdit && uniqueSpeakers.length > 0 && (
                  <form onSubmit={handleRenameSpeaker} className="flex flex-wrap gap-2 mb-4 pb-3 border-b border-zinc-800">
                    <select
                      value={renameFrom}
                      onChange={(e) => setRenameFrom(e.target.value)}
                      className="px-2.5 py-1.5 bg-zinc-950 border border-zinc-800 rounded text-xs"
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
                      className="px-2.5 py-1.5 bg-zinc-950 border border-zinc-800 rounded text-xs"
                    />
                    <button
                      type="submit"
                      className="px-3 py-1.5 bg-zinc-800 hover:bg-zinc-700 text-xs rounded"
                    >
                      Rename Speaker
                    </button>
                  </form>
                )}

                {segments.length > 0 && (
                  <div className="flex flex-wrap gap-2 mb-4">
                    <div className="relative flex-1 min-w-[180px]">
                      <Search className="h-3.5 w-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={transcriptQuery}
                        onChange={(e) => setTranscriptQuery(e.target.value)}
                        placeholder="Search transcript..."
                        className="w-full pl-8 pr-3 py-1.5 bg-zinc-950 border border-zinc-800 rounded text-xs focus:outline-none focus:border-indigo-500"
                      />
                    </div>
                    {uniqueSpeakers.length > 1 && (
                      <select
                        value={speakerFilter}
                        onChange={(e) => setSpeakerFilter(e.target.value)}
                        className="px-2.5 py-1.5 bg-zinc-950 border border-zinc-800 rounded text-xs"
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
                  <p className="text-sm text-zinc-500">
                    Transcript will stream here in real time during the call.
                  </p>
                ) : filteredSegments.length === 0 && !interim ? (
                  <p className="text-sm text-zinc-500">
                    No transcript segments match your search.
                  </p>
                ) : (
                  <div className="space-y-3 text-sm">
                    {filteredSegments.map((seg) => (
                      <div key={seg.id} className="group flex items-start justify-between gap-2">
                        <div className="flex-1">
                          <div className="flex items-center gap-2">
                            {audioObjectUrl ? (
                              <button
                                type="button"
                                onClick={() => seekToMs(seg.startTimeMs)}
                                title="Jump to timestamp"
                                className="text-xs font-mono text-indigo-400 hover:text-indigo-300 hover:underline"
                              >
                                {formatTimeMs(seg.startTimeMs)}
                              </button>
                            ) : (
                              <span className="text-xs font-mono text-zinc-500">
                                {formatTimeMs(seg.startTimeMs)}
                              </span>
                            )}
                            <span className="font-medium text-indigo-400">{seg.speaker}</span>
                            <span className="text-[11px] text-zinc-500">
                              {Math.round(seg.confidence * 100)}%
                            </span>
                          </div>
                          {editingSegId === seg.id ? (
                            <div className="flex items-center gap-2 mt-1">
                              <input
                                value={editingSegText}
                                onChange={(e) => setEditingSegText(e.target.value)}
                                className="flex-1 px-2 py-1 bg-zinc-950 border border-zinc-700 rounded text-sm"
                              />
                              <button
                                onClick={() => void saveSegmentEdit(seg.id)}
                                className="p-1 text-emerald-400"
                              >
                                <Check className="h-4 w-4" />
                              </button>
                              <button
                                onClick={() => setEditingSegId(null)}
                                className="p-1 text-zinc-400"
                              >
                                <X className="h-4 w-4" />
                              </button>
                            </div>
                          ) : (
                            <p className="text-zinc-300 mt-0.5">{seg.text}</p>
                          )}
                        </div>
                        {canEdit && editingSegId !== seg.id && (
                          <button
                            onClick={() => {
                              setEditingSegId(seg.id);
                              setEditingSegText(seg.text);
                            }}
                            className="opacity-0 group-hover:opacity-100 p-1 text-zinc-400 hover:text-white"
                            title="Edit segment"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                    {interim && (
                      <div>
                        <span className="font-medium text-indigo-300">{interim.speaker}: </span>
                        <span className="text-zinc-400 italic">{interim.text}</span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Participants */}
            <div className="border border-zinc-800 bg-zinc-900/50 rounded-xl p-5 h-fit">
              <div className="flex items-center gap-2 font-semibold mb-4">
                <Users className="h-4 w-4 text-indigo-400" />
                <h2>Participants</h2>
              </div>
              {meeting.participants.length === 0 ? (
                <p className="text-sm text-zinc-500">No participant talk-time stats yet.</p>
              ) : (
                <div className="space-y-3">
                  {meeting.participants.map((p) => (
                    <div key={p.id}>
                      <div className="flex justify-between text-xs mb-1">
                        <span className="text-zinc-200">{p.name}</span>
                        <span className="text-zinc-400">{p.talkPct}%</span>
                      </div>
                      <div className="h-2 bg-zinc-800 rounded-full overflow-hidden">
                        <div className="h-full bg-indigo-500" style={{ width: `${p.talkPct}%` }} />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}

export default function MeetingDetailPage() {
  return (
    <AppShell>
      <Suspense
        fallback={
          <div className="min-h-screen bg-zinc-950 text-zinc-400 flex items-center justify-center text-sm">
            Loading meeting...
          </div>
        }
      >
        <MeetingDetailContent />
      </Suspense>
    </AppShell>
  );
}
