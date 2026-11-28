"use client";

import { Suspense, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { AppShell } from "@/components/app-shell";
import type { TranscriptSegment } from "@nudge/types";
import { ArrowLeft, CheckCircle2, Circle } from "lucide-react";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";
const WS_URL = process.env.NEXT_PUBLIC_WS_URL ?? "ws://localhost:4001";

interface MeetingDetail {
  id: string;
  title: string;
  meetingUrl: string;
  status: string;
  aiSummary: string | null;
  participants: { id: string; name: string; talkPct: number }[];
  actionItems: { id: string; ownerName: string; task: string; deadline: string | null; done: boolean }[];
}

function MeetingDetailContent() {
  const { id } = useParams<{ id: string }>();
  const [meeting, setMeeting] = useState<MeetingDetail | null>(null);
  const [segments, setSegments] = useState<TranscriptSegment[]>([]);
  const [interim, setInterim] = useState<TranscriptSegment | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const token = localStorage.getItem("nudge_token");
    if (!token || !id) return;
    fetch(`${API_URL}/api/meetings/${id}`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        setMeeting(data?.meeting ?? null);
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, [id]);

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
        if (msg.type !== "transcript.chunk") return;
        if (msg.payload.isFinal) {
          setSegments((prev) => [...prev, msg.payload]);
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
  }, [id]);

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
          <div className="flex items-center justify-between mb-6">
            <div>
              <h1 className="text-2xl font-bold">{meeting.title}</h1>
              <p className="text-xs text-zinc-500 mt-1">{meeting.meetingUrl}</p>
            </div>
            <span className="text-xs px-3 py-1 rounded-full bg-zinc-800 border border-zinc-700 capitalize">
              {meeting.status}
            </span>
          </div>

          <div className="grid lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 space-y-6">
              <section className="p-5 rounded-lg border border-zinc-800 bg-zinc-900/40">
                <h2 className="font-semibold mb-4">Live Transcript</h2>
                {segments.length === 0 && !interim ? (
                  <p className="text-sm text-zinc-500">
                    Waiting for live transcript chunks...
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
                <p className="text-sm text-zinc-400">
                  {meeting.aiSummary ?? "No AI summary yet."}
                </p>
              </section>

              <section className="p-5 rounded-lg border border-zinc-800 bg-zinc-900/40">
                <h2 className="font-semibold mb-3">Action Items</h2>
                {meeting.actionItems.length === 0 ? (
                  <p className="text-sm text-zinc-500">No action items yet.</p>
                ) : (
                  <div className="space-y-2.5">
                    {meeting.actionItems.map((item) => (
                      <div key={item.id} className="flex items-start gap-2 text-sm">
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
                      </div>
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
