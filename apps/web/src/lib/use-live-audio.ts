"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { TranscriptSegment } from "@nudge/types";
import { TRANSCRIPTION_WS_URL, apiFetch } from "./api";

async function blobToBase64(blob: Blob): Promise<string> {
  const arrayBuffer = await blob.arrayBuffer();
  const bytes = new Uint8Array(arrayBuffer);
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

export function useLiveAudioCapture(
  meetingId: string | undefined,
  onSegment: (seg: TranscriptSegment) => void,
  onStopped?: () => void
) {
  const [recording, setRecording] = useState(false);
  const [uploadingRecording, setUploadingRecording] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [micError, setMicError] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const mimeTypeRef = useRef<string>("audio/webm");
  const wsOpenedRef = useRef<boolean>(false);

  const stopCapture = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send("STOP");
      wsRef.current.close();
    }
    wsRef.current = null;
    setRecording(false);

    const recorder = mediaRecorderRef.current;
    const shouldFallbackUpload = !wsOpenedRef.current;
    wsOpenedRef.current = false;
    if (recorder && recorder.state !== "inactive") {
      recorder.onstop = async () => {
        const chunks = chunksRef.current;
        chunksRef.current = [];
        if (shouldFallbackUpload && meetingId && chunks.length > 0) {
          const contentType = mimeTypeRef.current.split(";")[0] || "audio/webm";
          const blob = new Blob(chunks, { type: contentType });
          if (blob.size > 0) {
            setUploadingRecording(true);
            try {
              const audioBase64 = await blobToBase64(blob);
              const res = await apiFetch(`/api/meetings/${meetingId}/recording`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ audioBase64, contentType, ext: "webm" }),
              });
              if (!res.ok) {
                const data = await res.json().catch(() => ({}));
                setMicError(data.error ?? "Failed to save recording");
              }
            } catch {
              setMicError("Failed to save recording");
            } finally {
              setUploadingRecording(false);
            }
          }
        }
        onStopped?.();
      };
      recorder.stop();
    } else {
      onStopped?.();
    }
  }, [meetingId, onStopped]);

  const startCapture = useCallback(async () => {
    if (!meetingId || recording) return;
    setMicError(null);

    try {
      const token = typeof window !== "undefined" ? localStorage.getItem("nudge_token") : null;
      if (!token) {
        setMicError("Authentication required to stream audio");
        return;
      }

      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const ws = new WebSocket(
        `${TRANSCRIPTION_WS_URL}/ws/transcribe/${meetingId}?token=${encodeURIComponent(token)}`
      );
      wsRef.current = ws;

      ws.onmessage = (evt) => {
        try {
          const msg = JSON.parse(evt.data) as { type?: string; payload?: TranscriptSegment };
          if (msg.type === "transcript.chunk" && msg.payload) {
            onSegment(msg.payload);
          }
        } catch {
          // ignore
        }
      };

      ws.onopen = () => {
        wsOpenedRef.current = true;
        const mimeType = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
          ? "audio/webm;codecs=opus"
          : "audio/webm";
        mimeTypeRef.current = mimeType;
        chunksRef.current = [];
        const recorder = new MediaRecorder(stream, { mimeType });
        mediaRecorderRef.current = recorder;

        recorder.ondataavailable = (event) => {
          if (event.data.size > 0) {
            chunksRef.current.push(event.data);
            if (ws.readyState === WebSocket.OPEN) {
              ws.send(event.data);
            }
          }
        };

        recorder.start(500);
        setRecording(true);
        setElapsedSec(0);
        timerRef.current = setInterval(() => setElapsedSec((s) => s + 1), 1000);
      };

      ws.onerror = () => {
        setMicError("Live transcription WebSocket connection failed.");
        stopCapture();
      };
    } catch (err) {
      setMicError(err instanceof Error ? err.message : "Microphone permission denied");
    }
  }, [meetingId, onSegment, recording, stopCapture]);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      streamRef.current?.getTracks().forEach((t) => t.stop());
      wsRef.current?.close();
    };
  }, []);

  return { recording, uploadingRecording, elapsedSec, micError, startCapture, stopCapture };
}
