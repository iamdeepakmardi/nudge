import type { Request } from "express";
import { env } from "../lib/env.js";

export interface TranscriptSegmentDto {
  id: string;
  meetingId: string;
  speaker: string;
  text: string;
  startTimeMs: number;
  endTimeMs: number;
  confidence: number;
  isFinal: boolean;
}

export class TranscriptionServiceError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number = 502
  ) {
    super(message);
    this.name = "TranscriptionServiceError";
  }
}

export async function fetchTranscripts(meetingId: string): Promise<{ meetingId: string; segments: TranscriptSegmentDto[] }> {
  try {
    const resp = await fetch(`${env.TRANSCRIPTION_SERVICE_URL}/transcripts/${meetingId}`);
    if (!resp.ok) {
      return { meetingId, segments: [] };
    }
    return (await resp.json()) as { meetingId: string; segments: TranscriptSegmentDto[] };
  } catch {
    return { meetingId, segments: [] };
  }
}

export async function requestTranscription(meetingId: string, req: Request): Promise<TranscriptSegmentDto[]> {
  const contentType = req.headers["content-type"] ?? "";
  let transcribeResp: globalThis.Response;

  try {
    if (contentType.includes("multipart/form-data")) {
      transcribeResp = await fetch(
        `${env.TRANSCRIPTION_SERVICE_URL}/transcribe/file?meeting_id=${encodeURIComponent(meetingId)}`,
        {
          method: "POST",
          headers: { "content-type": contentType },
          body: req as unknown as BodyInit,
          duplex: "half",
        } as RequestInit
      );
    } else {
      const body = (req.body ?? {}) as { mode?: string; audioBase64?: string; filename?: string; mimeType?: string };
      if (body.mode === "upload" && body.audioBase64) {
        const buffer = Buffer.from(body.audioBase64, "base64");
        const form = new FormData();
        form.append("file", new Blob([buffer], { type: body.mimeType ?? "audio/webm" }), body.filename ?? "recording.webm");
        transcribeResp = await fetch(
          `${env.TRANSCRIPTION_SERVICE_URL}/transcribe/file?meeting_id=${encodeURIComponent(meetingId)}`,
          { method: "POST", body: form }
        );
      } else {
        transcribeResp = await fetch(
          `${env.TRANSCRIPTION_SERVICE_URL}/transcribe/demo?meeting_id=${encodeURIComponent(meetingId)}`,
          { method: "POST" }
        );
      }
    }
  } catch {
    throw new TranscriptionServiceError("Transcription service unavailable", 502);
  }

  if (!transcribeResp.ok) {
    throw new TranscriptionServiceError("Transcription failed", 502);
  }

  const transcribed = (await transcribeResp.json()) as { segments?: TranscriptSegmentDto[] };
  return transcribed.segments ?? [];
}
