"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import { AppShell } from "@/components/app-shell";
import { useWorkspace } from "@/components/workspace-context";
import { ActionItemsPanel } from "@/components/meeting/action-items-panel";
import { MeetingHeader } from "@/components/meeting/meeting-header";
import { MeetingQACard } from "@/components/meeting/meeting-qa-card";
import { ParticipantsPanel } from "@/components/meeting/participants-panel";
import { SeriesBar } from "@/components/meeting/series-bar";
import { SeriesScheduleModal } from "@/components/meeting/series-schedule-modal";
import { TranscriptPanel } from "@/components/meeting/transcript-panel";
import { queryKeys } from "@/hooks/query-keys";
import { useMeetingDetail, useMeetingTranscript } from "@/hooks/use-meetings";
import { WS_URL, meetingsApi } from "@/lib/api";
import { useLiveAudioCapture } from "@/lib/use-live-audio";
import type { TranscriptSegment } from "@nudge/types";
import { ArrowLeft } from "lucide-react";
import { Skeleton } from "@/components/ui/ui";

function MeetingDetailContent() {
  const { id } = useParams<{ id: string }>();
  const queryClient = useQueryClient();
  const { workspaces } = useWorkspace();
  const [interim, setInterim] = useState<TranscriptSegment | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [scheduleModalOpen, setScheduleModalOpen] = useState(false);
  const [audioState, setAudioState] = useState<{
    key: string;
    url: string | null;
    error: boolean;
  } | null>(null);
  const [wsStatus, setWsStatus] = useState<
    "connecting" | "connected" | "reconnecting" | "disconnected"
  >("connecting");

  const audioRef = useRef<HTMLAudioElement | null>(null);

  const detailQuery = useMeetingDetail(id);
  const transcriptQuery = useMeetingTranscript(id);

  const meeting = detailQuery.data?.meeting ?? null;
  const role = detailQuery.data?.role ?? null;
  const series = detailQuery.data?.series ?? null;
  const seriesOccurrences = detailQuery.data?.seriesOccurrences ?? [];
  const carriedOverActionItems = detailQuery.data?.carriedOverActionItems ?? [];
  const segments = transcriptQuery.data?.segments ?? [];
  const loading = detailQuery.isLoading;

  const invalidateMeeting = useCallback(() => {
    if (!id) return;
    void queryClient.invalidateQueries({ queryKey: queryKeys.meetings.detail(id) });
    void queryClient.invalidateQueries({ queryKey: queryKeys.meetings.transcript(id) });
  }, [id, queryClient]);

  const audioKey = id && meeting?.recordingUrl ? `${id}:${meeting.recordingUrl}` : "";

  useEffect(() => {
    if (!id || !meeting?.recordingUrl || !audioKey) return;
    let active = true;
    let objUrl: string | null = null;
    meetingsApi
      .getRecordingBlob(id)
      .then((blob) => {
        if (!active) return;
        objUrl = URL.createObjectURL(blob);
        setAudioState({ key: audioKey, url: objUrl, error: false });
      })
      .catch(() => {
        if (active) setAudioState({ key: audioKey, url: null, error: true });
      });
    return () => {
      active = false;
      if (objUrl) URL.revokeObjectURL(objUrl);
    };
  }, [id, meeting?.recordingUrl, audioKey]);

  const audioObjectUrl = audioState?.key === audioKey ? audioState.url : null;
  const audioError = audioState?.key === audioKey ? audioState.error : false;
  const loadingAudio = Boolean(meeting?.recordingUrl) && !audioObjectUrl && !audioError;

  const handleLiveSegment = useCallback(
    (segment: TranscriptSegment) => {
      if (segment.isFinal) {
        queryClient.setQueryData<{ segments: TranscriptSegment[] }>(
          queryKeys.meetings.transcript(id),
          (prev) => {
            const existing = prev?.segments ?? [];
            if (existing.some((s) => s.id === segment.id)) return prev;
            return { segments: [...existing, segment] };
          }
        );
        setInterim(null);
      } else {
        setInterim(segment);
      }
    },
    [id, queryClient]
  );

  const { recording, uploadingRecording, elapsedSec, micError, startCapture, stopCapture } =
    useLiveAudioCapture(id, handleLiveSegment, () => {
      setTimeout(invalidateMeeting, 1200);
    });

  useEffect(() => {
    if (!id) return;
    const token = localStorage.getItem("nudge_token");
    if (!token) return;

    let ws: WebSocket | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let closed = false;
    let attempt = 0;
    const MAX_RETRIES = 8;

    function connectWs() {
      const currentToken = localStorage.getItem("nudge_token");
      if (!currentToken || closed) {
        setWsStatus("disconnected");
        return;
      }
      ws = new WebSocket(`${WS_URL}?meetingId=${id}&token=${encodeURIComponent(currentToken)}`);
      ws.onopen = () => {
        attempt = 0;
        setWsStatus("connected");
      };
      ws.onmessage = (event) => {
        let msg: { type?: string; payload?: unknown };
        try {
          msg = JSON.parse(event.data) as { type?: string; payload?: unknown };
        } catch {
          return;
        }
        if (msg.type === "ai.complete" || msg.type === "bot.status" || msg.type === "ai.failed") {
          invalidateMeeting();
          return;
        }
        if (msg.type === "transcript.chunk" && msg.payload) {
          handleLiveSegment(msg.payload as TranscriptSegment);
        }
      };
      ws.onerror = () => setWsStatus("reconnecting");
      ws.onclose = () => {
        if (!closed && attempt < MAX_RETRIES) {
          setWsStatus("reconnecting");
          const delayMs = Math.min(16_000, 1000 * 2 ** attempt);
          attempt += 1;
          timer = setTimeout(connectWs, delayMs);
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
  }, [id, invalidateMeeting, handleLiveSegment]);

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
          {series && (
            <SeriesBar
              currentMeetingId={id}
              series={series}
              occurrences={seriesOccurrences}
              canEdit={canEdit}
              onEditSchedule={() => setScheduleModalOpen(true)}
              onError={setError}
            />
          )}

          <MeetingHeader
            meetingId={id}
            meeting={meeting}
            series={series}
            role={role}
            canEdit={canEdit}
            hasSegments={segments.length > 0}
            wsStatus={wsStatus}
            recording={recording}
            uploadingRecording={uploadingRecording}
            elapsedSec={elapsedSec}
            startCapture={startCapture}
            stopCapture={stopCapture}
            onMakeRecurring={() => setScheduleModalOpen(true)}
            onError={setError}
          />

          {scheduleModalOpen && (
            <SeriesScheduleModal
              meetingId={id}
              defaultTitle={meeting.title}
              defaultMeetingUrl={meeting.meetingUrl}
              series={series}
              onClose={() => setScheduleModalOpen(false)}
            />
          )}

          {(error || micError) && (
            <div
              role="alert"
              className="border border-red-200 bg-red-50 text-red-700 text-sm rounded-xl px-4 py-3 animate-in fade-in duration-150"
            >
              {error ?? micError}
            </div>
          )}

          {loadingAudio && !audioObjectUrl ? (
            <div className="border border-stone-200 bg-white rounded-2xl p-4 shadow-xs space-y-2">
              <Skeleton className="h-3 w-40" />
              <Skeleton className="h-10 w-full" />
            </div>
          ) : audioObjectUrl ? (
            <div className="border border-stone-200 bg-white rounded-2xl p-4 shadow-xs">
              <p className="text-xs font-semibold text-stone-600 mb-2">
                Meeting Recording Playback
              </p>
              <audio ref={audioRef} controls src={audioObjectUrl} className="w-full" />
            </div>
          ) : null}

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
                carriedOverActionItems={carriedOverActionItems}
                workspacePeople={workspacePeople}
                canEdit={canEdit}
              />

              <MeetingQACard
                meetingId={id}
                hasSegments={segments.length > 0}
                hasAudio={Boolean(audioObjectUrl)}
                onSeekToMs={seekToMs}
              />

              <TranscriptPanel
                meetingId={id}
                meetingTitle={meeting.title}
                segments={segments}
                isLoading={transcriptQuery.isLoading}
                interim={interim}
                canEdit={canEdit}
                hasAudio={Boolean(audioObjectUrl)}
                onSeekToMs={seekToMs}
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
