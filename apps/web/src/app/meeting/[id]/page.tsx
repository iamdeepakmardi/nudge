"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AppShell } from "@/components/app-shell";
import { useWorkspace } from "@/features/workspaces/context";
import { workspacesApi } from "@/features/workspaces/api";
import { ActionItemsPanel } from "@/features/meetings/components/action-items-panel";
import {
  SmartChaptersPanel,
  TopicTrackersPanel,
} from "@/features/meetings/components/chapters-and-trackers-panels";
import { MeetingHeader } from "@/features/meetings/components/meeting-header";
import { MeetingQACard } from "@/features/meetings/components/meeting-qa-card";
import { ParticipantsPanel } from "@/features/meetings/components/participants-panel";
import { SeriesBar } from "@/features/meetings/components/series-bar";
import { SeriesScheduleModal } from "@/features/meetings/components/series-schedule-modal";
import { TranscriptPanel } from "@/features/meetings/components/transcript-panel";
import { queryKeys } from "@/lib/query-keys";
import { useAnalyzeMeeting, useMeetingDetail, useMeetingTranscript } from "@/features/meetings/hooks/use-meetings";
import { WS_URL, refreshAccessToken } from "@/lib/api/client";
import { meetingsApi } from "@/features/meetings/api";
import { useLiveAudioCapture } from "@/features/meetings/hooks/use-live-audio";
import type { TranscriptSegment } from "@motivecho/types";
import { ArrowLeft, Download } from "lucide-react";
import { Skeleton } from "@/components/ui/ui";

function MeetingDetailContent() {
  const { id } = useParams<{ id: string }>();
  const queryClient = useQueryClient();
  const { workspaces } = useWorkspace();
  const meetingQuery = useMeetingDetail(id ?? "");
  const meetingWorkspaceId = meetingQuery.data?.meeting?.workspaceId;
  const templatesQuery = useQuery({
    queryKey: ["workspace-templates", meetingWorkspaceId],
    queryFn: () => workspacesApi.listTemplates(meetingWorkspaceId!),
    enabled: Boolean(meetingWorkspaceId),
  });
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
  const [playbackRate, setPlaybackRate] = useState(1);
  const [currentAudioMs, setCurrentAudioMs] = useState(0);
  const [isAudioPlaying, setIsAudioPlaying] = useState(false);
  const [translating, setTranslating] = useState(false);
  const [translatedSummary, setTranslatedSummary] = useState<{
    language: string;
    summary: string;
  } | null>(null);
  const [selectedTemplate, setSelectedTemplate] = useState<string>("");
  const analyzeMutation = useAnalyzeMeeting(id ?? "");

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
    async function handleTranslate(targetLanguage: string) {
    if (!id || !targetLanguage) {
      setTranslatedSummary(null);
      return;
    }
    setTranslating(true);
    setError(null);
    try {
      const res = await meetingsApi.translate(id, targetLanguage);
      setTranslatedSummary({
        language: res.target_language,
        summary: res.summary.map((line) => `• ${line}`).join("\n"),
      });
    } catch {
      setError("Failed to translate meeting notes.");
    } finally {
      setTranslating(false);
    }
  }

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
    const token = localStorage.getItem("motivecho_token");
    if (!token) return;

    let ws: WebSocket | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let closed = false;
    let attempt = 0;
    const MAX_RETRIES = 8;

    async function connectWs() {
      let currentToken = localStorage.getItem("motivecho_token");
      if (attempt > 0) {
        const refreshed = await refreshAccessToken().catch(() => null);
        if (refreshed) currentToken = refreshed;
      }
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
    async function handleTranslate(targetLanguage: string) {
    if (!id || !targetLanguage) {
      setTranslatedSummary(null);
      return;
    }
    setTranslating(true);
    setError(null);
    try {
      const res = await meetingsApi.translate(id, targetLanguage);
      setTranslatedSummary({
        language: res.target_language,
        summary: res.summary.map((line) => `• ${line}`).join("\n"),
      });
    } catch {
      setError("Failed to translate meeting notes.");
    } finally {
      setTranslating(false);
    }
  }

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
    audio.playbackRate = playbackRate;
    void audio.play().catch(() => {});
  }

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate, audioObjectUrl]);

  function buildNotesMarkdown() {
    if (!meeting) return "";
    const lines: string[] = [`# ${meeting.title}`, ""];
    if (meeting.startedAt) {
      lines.push(`**Date:** ${new Date(meeting.startedAt).toLocaleString()}`, "");
    }
    if (meeting.aiSummary) {
      lines.push("## Executive Summary", "", meeting.aiSummary, "");
    }
    if (meeting.decisions && meeting.decisions.length > 0) {
      lines.push("## Key Decisions", "");
      for (const d of meeting.decisions) lines.push(`- ${d}`);
      lines.push("");
    }
    if (meeting.actionItems.length > 0) {
      lines.push("## Action Items", "");
      for (const item of meeting.actionItems) {
        const mark = item.done ? "x" : " ";
        const owner = item.ownerName ? `**${item.ownerName}**: ` : "";
        const deadline = item.deadline ? ` *(due ${item.deadline})*` : "";
        lines.push(`- [${mark}] ${owner}${item.task}${deadline}`);
      }
      lines.push("");
    }
    if (meeting.participants.length > 0) {
      lines.push("## Participants", "");
      for (const p of meeting.participants) {
        lines.push(`- ${p.name} (${p.talkPct}% talk time)`);
      }
      lines.push("");
    }
    return lines.join("\n");
  }

  function exportNotesMarkdown() {
    if (!meeting) return;
    const md = buildNotesMarkdown();
    const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${meeting.title || "meeting-notes"}.md`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function exportNotesPdf() {
    if (!meeting) return;
    const escapeHtml = (str: string) =>
      str
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");

    const decisionsHtml =
      meeting.decisions && meeting.decisions.length > 0
        ? `<h2>Key Decisions</h2><ul>${meeting.decisions
            .map((d) => `<li>${escapeHtml(d)}</li>`)
            .join("")}</ul>`
        : "";

    const actionItemsHtml =
      meeting.actionItems.length > 0
        ? `<h2>Action Items</h2><ul>${meeting.actionItems
            .map(
              (item) =>
                `<li>${item.done ? "☑" : "☐"} <strong>${escapeHtml(
                  item.ownerName || "Unassigned"
                )}</strong>: ${escapeHtml(item.task)}${
                  item.deadline ? ` <em>(${escapeHtml(item.deadline)})</em>` : ""
                }</li>`
            )
            .join("")}</ul>`
        : "";

    const win = window.open("", "_blank", "noopener,noreferrer");
    if (!win) {
      setError("Please allow pop-ups to export PDF notes.");
      return;
    }
    win.document.write(`<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(meeting.title)} - Notes</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: #1c1917; max-width: 760px; margin: 40px auto; padding: 0 24px; line-height: 1.6; }
    h1 { font-size: 24px; margin-bottom: 4px; }
    h2 { font-size: 16px; margin-top: 24px; border-bottom: 1px solid #e7e5e4; padding-bottom: 4px; }
    .meta { color: #78716c; font-size: 13px; margin-bottom: 24px; }
    p { white-space: pre-line; }
    ul { padding-left: 20px; }
    li { margin-bottom: 6px; }
  </style>
</head>
<body>
  <h1>${escapeHtml(meeting.title)}</h1>
  <div class="meta">${meeting.startedAt ? escapeHtml(new Date(meeting.startedAt).toLocaleString()) : ""}</div>
  ${meeting.aiSummary ? `<h2>Executive Summary</h2><p>${escapeHtml(meeting.aiSummary)}</p>` : ""}
  ${decisionsHtml}
  ${actionItemsHtml}
</body>
</html>`);
    win.document.close();
    win.focus();
    win.print();
  }

  const hasExportableNotes = Boolean(
    meeting?.aiSummary || (meeting?.decisions && meeting.decisions.length > 0) || meeting?.actionItems.length
  );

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

  async function handleTranslate(targetLanguage: string) {
    if (!id || !targetLanguage) {
      setTranslatedSummary(null);
      return;
    }
    setTranslating(true);
    setError(null);
    try {
      const res = await meetingsApi.translate(id, targetLanguage);
      setTranslatedSummary({
        language: res.target_language,
        summary: res.summary.map((line) => `• ${line}`).join("\n"),
      });
    } catch {
      setError("Failed to translate meeting notes.");
    } finally {
      setTranslating(false);
    }
  }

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
      ) : detailQuery.isError ? (
        <div className="border border-red-200 bg-red-50 text-red-700 rounded-2xl p-6 text-sm flex items-center justify-between gap-4">
          <span>Failed to load meeting details.</span>
          <button
            type="button"
            onClick={() => void detailQuery.refetch()}
            className="px-3 py-1.5 rounded-lg bg-white border border-red-200 text-red-700 hover:bg-red-100 text-xs font-medium cursor-pointer"
          >
            Retry
          </button>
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
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                <p className="text-xs font-semibold text-stone-600">
                  Meeting Recording Playback
                </p>
                <div className="flex items-center gap-1" role="group" aria-label="Playback speed">
                  {[0.75, 1, 1.25, 1.5, 1.75, 2].map((rate) => (
                    <button
                      key={rate}
                      type="button"
                      onClick={() => setPlaybackRate(rate)}
                      className={`text-xs font-medium px-2 py-0.5 rounded-md border transition-colors cursor-pointer ${
                        playbackRate === rate
                          ? "bg-orange-600 text-white border-orange-600"
                          : "bg-stone-50 text-stone-600 border-stone-200 hover:bg-stone-100"
                      }`}
                    >
                      {rate}x
                    </button>
                  ))}
                </div>
              </div>
              <audio
                ref={audioRef}
                controls
                src={audioObjectUrl}
                onLoadedMetadata={() => {
                  if (audioRef.current) audioRef.current.playbackRate = playbackRate;
                }}
                onPlay={() => {
                  if (audioRef.current) audioRef.current.playbackRate = playbackRate;
                  setIsAudioPlaying(true);
                }}
                onPause={() => setIsAudioPlaying(false)}
                onEnded={() => setIsAudioPlaying(false)}
                onTimeUpdate={(e) =>
                  setCurrentAudioMs(Math.round(e.currentTarget.currentTime * 1000))
                }
                onSeeked={(e) =>
                  setCurrentAudioMs(Math.round(e.currentTarget.currentTime * 1000))
                }
                className="w-full"
              />
            </div>
          ) : null}

          <div className="grid lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 space-y-6">
              <div className="border border-stone-200 bg-white rounded-2xl p-5 shadow-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <h2 className="font-semibold text-stone-900">AI Executive Summary</h2>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {canEdit && segments.length > 0 && (
                      <>
                        <select
                          aria-label="Summary template"
                          value={selectedTemplate || meeting.templateKey || "general"}
                          onChange={(e) => setSelectedTemplate(e.target.value)}
                          className="text-xs font-medium px-2 py-1 rounded-lg bg-stone-100 text-stone-700 border border-stone-200 focus:outline-none focus:border-orange-500 cursor-pointer"
                        >
                          {(templatesQuery.data?.presets ?? [{ id: "general", name: "General Meeting" }]).map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name}
                            </option>
                          ))}
                          {(templatesQuery.data?.templates ?? []).map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.name}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          disabled={analyzeMutation.isPending}
                          onClick={() =>
                            void analyzeMutation.mutateAsync(
                              selectedTemplate || meeting.templateKey || "general"
                            )
                          }
                          className="text-xs font-medium px-2.5 py-1 rounded-lg bg-orange-50 hover:bg-orange-100 text-orange-700 border border-orange-200 transition-colors cursor-pointer disabled:opacity-50"
                        >
                          {analyzeMutation.isPending ? "Analyzing..." : "Re-analyze"}
                        </button>
                      </>
                    )}
                    {hasExportableNotes && (
                      <>
                        <select
                          aria-label="Translate summary"
                          disabled={translating}
                          value={translatedSummary?.language ?? ""}
                          onChange={(e) => void handleTranslate(e.target.value)}
                          className="text-xs font-medium px-2 py-1 rounded-lg bg-stone-100 text-stone-700 border border-stone-200 focus:outline-none focus:border-orange-500 cursor-pointer"
                        >
                          <option value="">{translating ? "Translating..." : "Original"}</option>
                          <option value="en">English</option>
                          <option value="es">Spanish</option>
                          <option value="fr">French</option>
                          <option value="de">German</option>
                          <option value="hi">Hindi</option>
                          <option value="ja">Japanese</option>
                          <option value="pt">Portuguese</option>
                        </select>
                        <Download className="h-3.5 w-3.5 text-stone-400" />
                        <button
                          type="button"
                          onClick={exportNotesMarkdown}
                          className="text-xs font-medium px-2.5 py-1 rounded-lg bg-stone-100 hover:bg-orange-50 text-stone-700 hover:text-orange-700 border border-stone-200 transition-colors cursor-pointer"
                        >
                          MD
                        </button>
                        <button
                          type="button"
                          onClick={exportNotesPdf}
                          className="text-xs font-medium px-2.5 py-1 rounded-lg bg-stone-100 hover:bg-orange-50 text-stone-700 hover:text-orange-700 border border-stone-200 transition-colors cursor-pointer"
                        >
                          PDF
                        </button>
                      </>
                    )}
                  </div>
                </div>
                {translatedSummary?.summary || meeting.aiSummary ? (
                  <p className="text-sm text-stone-700 whitespace-pre-line leading-relaxed">
                    {translatedSummary?.summary ?? meeting.aiSummary}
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
                currentTimeMs={currentAudioMs}
                isPlaying={isAudioPlaying}
                onSeekToMs={seekToMs}
              />
            </div>

              <div className="space-y-6">
                <ParticipantsPanel participants={meeting.participants} />
                <SmartChaptersPanel
                  chapters={meeting.chapters ?? []}
                  hasAudio={Boolean(audioObjectUrl)}
                  onSeekToMs={seekToMs}
                />
                <TopicTrackersPanel
                  topicMatches={meeting.topicMatches ?? []}
                  hasAudio={Boolean(audioObjectUrl)}
                  onSeekToMs={seekToMs}
                />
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
