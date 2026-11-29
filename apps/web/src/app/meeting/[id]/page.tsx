"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { AppShell } from "@/components/app-shell";
import type { TranscriptSegment } from "@nudge/types";
import { ArrowLeft, CheckCircle2, Circle, Play, Upload, Users } from "lucide-react";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";
const WS_URL = process.env.NEXT_PUBLIC_WS_URL ?? "ws://localhost:4001";

interface ActionItem {
  id: string;
  ownerName: string;
  task: string;
  deadline: string | null;
  done: boolean;
}

interface MeetingDetail {
  id: string;
  title: string;
  meetingUrl: string;
  status: string;
  aiSummary: string | null;
  participants: { id: string; name: string; talkPct: number }[];
  actionItems: ActionItem[];
}

function MeetingDetailContent() {
  const { id } = useParams<{ id: string }>();
  const [meeting, setMeeting] = useState<MeetingDetail | null>(null);
  const [segments, setSegments] = useState<TranscriptSegment[]>([]);
  const [interim, setInterim] = useState<TranscriptSegment | null>(null);
  const [loading, setLoading] = useState(true);
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadMeeting = useCallback(async () => {
    const token = localStorage.getItem("nudge_token");
    if (!token || !id) return;
    const [meetingRes, transcriptRes] = await Promise.all([
      fetch(`${API_URL}/api/meetings/${id}`, {
        headers: { Authorization: `Bearer ${token}` },
      }),
      fetch(`${API_URL}/api/meetings/${id}/transcript`, {
        headers: { Authorization: `Bearer ${token}` },
      }),
    ]);

    if (meetingRes.ok) {
      const data = await meetingRes.json();
      setMeeting(data?.meeting ?? null);
    }
    if (transcriptRes.ok) {
      const tData = await transcriptRes.json();
      if (Array.isArray(tData?.segments) && tData.segments.length > 0) {
        setSegments(tData.segments);
      }
    }
    setLoading(false);
  }, [id]);

  useEffect(() => {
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
      ws.onmessage = (event) => {
        const msg = JSON.parse(event.data) as { type: string; payload: TranscriptSegment };
        if (msg.type === "ai.complete") {
          void loadMeeting();
          return;
        }
        if (msg.type !== "transcript.chunk") return;
        if (msg.payload.isFinal) {
          setSegments((prev) =>
            prev.some((s) => s.id === msg.payload.id) ? prev : [...prev, msg.payload]
          );
          setInterim(null);
        } else {
          setInterim(msg.payload);
        }
      };
      ws.onclose = () => {
        if (!closed) {
          timer = setTimeout(connectWs, 2000);
        }
      };
    }

    connectWs();
    return () => {
      closed = true;
      if (timer) clearTimeout(timer);
      ws?.close();
    };
  }, [id, loadMeeting]);

  async function runDemoTranscribe() {
    const token = localStorage.getItem("nudge_token");
    if (!token || !id) return;
    setProcessing(true);
    setError(null);
    try {
      const res = await fetch(`${API_URL}/api/meetings/${id}/transcribe`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ mode: "demo" }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error ?? "Failed to run demo transcription");
        return;
      }
      const data = await res.json();
      if (data.meeting) setMeeting(data.meeting);
      if (Array.isArray(data.segments)) setSegments(data.segments);
    } finally {
      setProcessing(false);
    }
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    const token = localStorage.getItem("nudge_token");
    if (!file || !token || !id) return;
    setProcessing(true);
    setError(null);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch(`${API_URL}/api/meetings/${id}/transcribe`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: formData,
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error ?? "Failed to transcribe uploaded audio");
        return;
      }
      const data = await res.json();
      if (data.meeting) setMeeting(data.meeting);
      if (Array.isArray(data.segments)) setSegments(data.segments);
    } finally {
      setProcessing(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  async function toggleActionItem(item: ActionItem) {
    const token = localStorage.getItem("nudge_token");
    if (!token || !meeting) return;
    const nextDone = !item.done;
    setMeeting({
      ...meeting,
      actionItems: meeting.actionItems.map((a) =>
        a.id === item.id ? { ...a, done: nextDone } : a
      ),
    });
    const res = await fetch(`${API_URL}/api/meetings/${meeting.id}/action-items/${item.id}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ done: nextDone }),
    });
    if (!res.ok) {
      await loadMeeting();
    }
  }

  return (
    <AppShell>
      <Link
        href="/dashboard"
        className="inline-flex items-center gap-1.5 text-xs text-zinc-400 hover:text-white mb-4"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Back to Dashboard
      </Link>

      {loading ? (
        <p className="text-sm text-zinc-400">Loading meeting...</p>
      ) : !meeting ? (
        <p className="text-sm text-zinc-400">Meeting not found.</p>
      ) : (
        <>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
            <div>
              <h1 className="text-2xl font-bold">{meeting.title}</h1>
              <p className="text-xs text-zinc-500 mt-1">{meeting.meetingUrl}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="audio/*,video/*"
                onChange={handleFileUpload}
                className="hidden"
              />
              <button
                type="button"
                disabled={processing}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-200 disabled:opacity-50"
              >
                <Upload className="h-3.5 w-3.5" />
                Upload Audio
              </button>
              <button
                type="button"
                disabled={processing}
                onClick={runDemoTranscribe}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium bg-indigo-600 hover:bg-indigo-500 text-white disabled:opacity-50"
              >
                <Play className="h-3.5 w-3.5" />
                {processing ? "Processing..." : "Run Demo Transcript"}
              </button>
              <span className="text-xs px-3 py-1 rounded-full bg-zinc-800 border border-zinc-700 capitalize">
                {meeting.status}
              </span>
            </div>
          </div>

          {error && (
            <div className="mb-4 p-3 rounded-md border border-red-800 bg-red-950/40 text-xs text-red-300">
              {error}
            </div>
          )}

          <div className="grid lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 space-y-6">
              <section className="p-5 rounded-lg border border-zinc-800 bg-zinc-900/40">
                <h2 className="font-semibold mb-4">Transcript</h2>
                {segments.length === 0 && !interim ? (
                  <p className="text-sm text-zinc-500">
                    No transcript yet. Upload an audio recording or click &ldquo;Run Demo Transcript&rdquo; above.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {segments.map((seg) => (
                      <div key={seg.id} className="text-sm">
                        <span className="font-semibold text-indigo-400 mr-2">{seg.speaker}:</span>
                        <span className="text-zinc-200">{seg.text}</span>
                      </div>
                    ))}
                    {interim && (
                      <div className="text-sm opacity-60 italic">
                        <span className="font-semibold text-indigo-400 mr-2">{interim.speaker}:</span>
                        <span>{interim.text}</span>
                      </div>
                    )}
                  </div>
                )}
              </section>
            </div>

            <div className="space-y-6">
              <section className="p-5 rounded-lg border border-zinc-800 bg-zinc-900/40">
                <h2 className="font-semibold mb-3">AI Summary</h2>
                <p className="text-sm text-zinc-300 whitespace-pre-line">
                  {meeting.aiSummary ?? "No AI summary yet."}
                </p>
              </section>

              <section className="p-5 rounded-lg border border-zinc-800 bg-zinc-900/40">
                <h2 className="font-semibold mb-3 flex items-center gap-2">
                  <Users className="h-4 w-4 text-indigo-400" />
                  Participant Talk-Time
                </h2>
                {meeting.participants.length === 0 ? (
                  <p className="text-sm text-zinc-500">No participant metrics yet.</p>
                ) : (
                  <div className="space-y-3">
                    {meeting.participants.map((p) => (
                      <div key={p.id}>
                        <div className="flex justify-between text-xs mb-1">
                          <span className="text-zinc-200">{p.name}</span>
                          <span className="text-zinc-400">{p.talkPct}%</span>
                        </div>
                        <div className="h-1.5 rounded-full bg-zinc-800 overflow-hidden">
                          <div
                            className="h-full bg-indigo-500 rounded-full"
                            style={{ width: `${Math.min(100, Math.max(0, p.talkPct))}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <section className="p-5 rounded-lg border border-zinc-800 bg-zinc-900/40">
                <h2 className="font-semibold mb-3">Action Items</h2>
                {meeting.actionItems.length === 0 ? (
                  <p className="text-sm text-zinc-500">No action items yet.</p>
                ) : (
                  <div className="space-y-2.5">
                    {meeting.actionItems.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => toggleActionItem(item)}
                        className="w-full text-left flex items-start gap-2 text-sm hover:bg-zinc-800/40 p-1.5 -m-1.5 rounded transition-colors"
                      >
                        {item.done ? (
                          <CheckCircle2 className="h-4 w-4 text-emerald-400 mt-0.5 shrink-0" />
                        ) : (
                          <Circle className="h-4 w-4 text-zinc-500 mt-0.5 shrink-0" />
                        )}
                        <div>
                          <p className={item.done ? "line-through text-zinc-500" : "text-zinc-200"}>
                            {item.task}
                          </p>
                          <p className="text-xs text-zinc-500">
                            {item.ownerName} {item.deadline ? `· Due ${item.deadline}` : ""}
                          </p>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </section>
            </div>
          </div>
        </>
      )}
    </AppShell>
  );
}

export default function MeetingDetailPage() {
  return (
    <Suspense fallback={<div className="p-6 text-sm text-zinc-400">Loading meeting...</div>}>
      <MeetingDetailContent />
    </Suspense>
  );
}
