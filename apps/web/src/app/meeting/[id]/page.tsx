"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { AppShell } from "@/components/app-shell";
import { useWorkspace } from "@/components/workspace-context";
import { ActionItemsPanel } from "@/components/meeting/action-items-panel";
import { MeetingHeader } from "@/components/meeting/meeting-header";
import { ParticipantsPanel } from "@/components/meeting/participants-panel";
import { TranscriptPanel } from "@/components/meeting/transcript-panel";
import { MeetingDetail, WorkspaceRole } from "@/components/meeting/types";
import { WS_URL, apiFetch } from "@/lib/api";
import { useLiveAudioCapture } from "@/lib/use-live-audio";
import type { TranscriptSegment } from "@nudge/types";
import { ArrowLeft } from "lucide-react";

function MeetingDetailContent() {
  const { id } = useParams<{ id: string }>();
  const { workspaces } = useWorkspace();
  const [meeting, setMeeting] = useState<MeetingDetail | null>(null);
  const [role, setRole] = useState<WorkspaceRole | null>(null);
  const [segments, setSegments] = useState<TranscriptSegment[]>([]);
  const [interim, setInterim] = useState<TranscriptSegment | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [audioObjectUrl, setAudioObjectUrl] = useState<string | null>(null);
  const [wsStatus, setWsStatus] = useState<
    "connecting" | "connected" | "reconnecting" | "disconnected"
  >("connecting");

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
      setSegments((prev) => (prev.some((s) => s.id === segment.id) ? prev : [...prev, segment]));
      setInterim(null);
    } else {
      setInterim(segment);
    }
  }, []);

  const { recording, uploadingRecording, elapsedSec, micError, startCapture, stopCapture } =
    useLiveAudioCapture(id, handleLiveSegment, () => {
      setTimeout(() => void loadMeeting(), 1200);
    });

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

  function seekToMs(ms: number) {
    const audio = audioRef.current;
    if (!audio) return;
    audio.currentTime = Math.max(0, ms / 1000);
    void audio.play().catch(() => {});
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
  const canEdit = role !== null && role !== "viewer";

  return (
    <>
      <Link
        href="/dashboard"
        className="inline-flex items-center gap-1.5 text-sm font-medium text-stone-500 hover:text-orange-600 mb-4 transition-colors"
      >
        <ArrowLeft className="h-4 w-4" /> Back to meetings
      </Link>

      {loading ? (
        <div className="space-y-4">
          <div className="h-24 rounded-2xl bg-white border border-stone-200 animate-pulse" />
          <div className="grid lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 space-y-4">
              <div className="h-44 rounded-2xl bg-white border border-stone-200 animate-pulse" />
              <div className="h-64 rounded-2xl bg-white border border-stone-200 animate-pulse" />
            </div>
            <div className="h-52 rounded-2xl bg-white border border-stone-200 animate-pulse" />
          </div>
        </div>
      ) : !meeting ? (
        <div className="border border-red-200 bg-red-50 text-red-700 rounded-2xl p-6 text-sm">
          Meeting not found.
        </div>
      ) : (
        <div className="space-y-6">
          <MeetingHeader
            meetingId={id}
            meeting={meeting}
            role={role}
            canEdit={canEdit}
            hasSegments={segments.length > 0}
            wsStatus={wsStatus}
            recording={recording}
            uploadingRecording={uploadingRecording}
            elapsedSec={elapsedSec}
            startCapture={startCapture}
            stopCapture={stopCapture}
            onReload={loadMeeting}
            onError={setError}
          />

          {(error || micError) && (
            <div className="border border-red-200 bg-red-50 text-red-700 text-sm rounded-xl px-4 py-3">
              {error ?? micError}
            </div>
          )}

          {audioObjectUrl && (
            <div className="border border-stone-200 bg-white rounded-2xl p-4 shadow-xs">
              <p className="text-xs font-semibold text-stone-600 mb-2">
                Meeting Recording Playback
              </p>
              <audio ref={audioRef} controls src={audioObjectUrl} className="w-full" />
            </div>
          )}

          <div className="grid lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 space-y-6">
              <div className="border border-stone-200 bg-white rounded-2xl p-5 shadow-xs">
                <h2 className="font-semibold text-stone-900 mb-3">AI Executive Summary</h2>
                {meeting.aiSummary ? (
                  <p className="text-sm text-stone-700 whitespace-pre-line leading-relaxed">
                    {meeting.aiSummary}
                  </p>
                ) : (
                  <p className="text-sm text-stone-500">
                    No summary yet. Send the bot, record live mic, or upload an audio/video
                    recording.
                  </p>
                )}
              </div>

              {meeting.decisions && meeting.decisions.length > 0 && (
                <div className="border border-stone-200 bg-white rounded-2xl p-5 shadow-xs">
                  <h2 className="font-semibold text-stone-900 mb-3">Key Decisions</h2>
                  <ul className="space-y-2 text-sm text-stone-700 list-disc pl-5">
                    {meeting.decisions.map((d, idx) => (
                      <li key={idx}>{d}</li>
                    ))}
                  </ul>
                </div>
              )}

              <ActionItemsPanel
                meetingId={id}
                actionItems={meeting.actionItems}
                workspacePeople={workspacePeople}
                canEdit={canEdit}
                onReload={loadMeeting}
              />

              <TranscriptPanel
                meetingId={id}
                meetingTitle={meeting.title}
                segments={segments}
                setSegments={setSegments}
                interim={interim}
                canEdit={canEdit}
                hasAudio={Boolean(audioObjectUrl)}
                onSeekToMs={seekToMs}
                onReload={loadMeeting}
              />
            </div>

            <ParticipantsPanel participants={meeting.participants} />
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
          <div className="min-h-screen bg-stone-50 text-stone-500 flex items-center justify-center text-sm">
            Loading meeting...
          </div>
        }
      >
        <MeetingDetailContent />
      </Suspense>
    </AppShell>
  );
}
