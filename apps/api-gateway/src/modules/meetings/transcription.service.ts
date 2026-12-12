import type { Request } from "express";
import { env } from "../../core/env.js";
import { AppError } from "../../core/errors.js";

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

export class TranscriptionServiceError extends AppError {
  constructor(message: string, statusCode: number = 502) {
    super(statusCode, message);
    this.name = "TranscriptionServiceError";
  }
}

function serviceAuthHeaders(): Record<string, string> {
  return env.INTERNAL_SERVICE_SECRET ? { "x-service-token": env.INTERNAL_SERVICE_SECRET } : {};
}

export async function fetchTranscripts(
  meetingId: string
): Promise<{ meetingId: string; segments: TranscriptSegmentDto[] }> {
  try {
    const resp = await fetch(`${env.TRANSCRIPTION_SERVICE_URL}/transcripts/${meetingId}`, {
      headers: serviceAuthHeaders(),
      signal: AbortSignal.timeout(10_000),
    });
    if (!resp.ok) {
      return { meetingId, segments: [] };
    }
    return (await resp.json()) as { meetingId: string; segments: TranscriptSegmentDto[] };
  } catch {
    return { meetingId, segments: [] };
  }
}

export async function requestTranscription(
  meetingId: string,
  req: Request
): Promise<TranscriptSegmentDto[]> {
  const contentType = req.headers["content-type"] ?? "";
  let transcribeResp: globalThis.Response;

  try {
    if (contentType.includes("multipart/form-data")) {
      transcribeResp = await fetch(
        `${env.TRANSCRIPTION_SERVICE_URL}/transcribe/file?meeting_id=${encodeURIComponent(meetingId)}`,
        {
          method: "POST",
          headers: { "content-type": contentType, ...serviceAuthHeaders() },
          body: req as unknown as BodyInit,
          duplex: "half",
          signal: AbortSignal.timeout(60_000),
        } as RequestInit
      );
    } else {
      const body = (req.body ?? {}) as {
        mode?: string;
        audioBase64?: string;
        filename?: string;
        mimeType?: string;
      };
      if (!body.audioBase64) {
        throw new TranscriptionServiceError(
          "Audio file or audioBase64 is required for real transcription.",
          400
        );
      }
      const buffer = Buffer.from(body.audioBase64, "base64");
      const form = new FormData();
      form.append(
        "file",
        new Blob([buffer], { type: body.mimeType ?? "audio/webm" }),
        body.filename ?? "recording.webm"
      );
      transcribeResp = await fetch(
        `${env.TRANSCRIPTION_SERVICE_URL}/transcribe/file?meeting_id=${encodeURIComponent(meetingId)}`,
        {
          method: "POST",
          headers: serviceAuthHeaders(),
          body: form,
          signal: AbortSignal.timeout(60_000),
        }
      );
    }
  } catch (err) {
    if (err instanceof TranscriptionServiceError) throw err;
    throw new TranscriptionServiceError("Transcription service unavailable", 502);
  }

  if (!transcribeResp.ok) {
    const errBody = (await transcribeResp.json().catch(() => ({}))) as {
      detail?: string;
      error?: string;
    };
    throw new TranscriptionServiceError(
      errBody.detail ?? errBody.error ?? "Transcription failed",
      transcribeResp.status >= 400 && transcribeResp.status < 600 ? transcribeResp.status : 502
    );
  }

  const transcribed = (await transcribeResp.json()) as { segments?: TranscriptSegmentDto[] };
  return transcribed.segments ?? [];
}
