"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { TranscriptSegment } from "@nudge/types";
import { TRANSCRIPTION_WS_URL } from "./api";

export function useLiveAudioCapture(
  meetingId: string | undefined,
  onSegment: (seg: TranscriptSegment) => void,
  onStopped?: () => void
) {
  const [recording, setRecording] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [micError, setMicError] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const stopCapture = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
      mediaRecorderRef.current.stop();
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
    onStopped?.();
  }, [onStopped]);

  const startCapture = useCallback(async () => {
    if (!meetingId || recording) return;
    setMicError(null);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const ws = new WebSocket(`${TRANSCRIPTION_WS_URL}/ws/transcribe/${meetingId}`);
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
        const mimeType = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
          ? "audio/webm;codecs=opus"
          : "audio/webm";
        const recorder = new MediaRecorder(stream, { mimeType });
        mediaRecorderRef.current = recorder;

        recorder.ondataavailable = (event) => {
          if (event.data.size > 0 && ws.readyState === WebSocket.OPEN) {
            ws.send(event.data);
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

  return { recording, elapsedSec, micError, startCapture, stopCapture };
}
