"use client";

import { useState, type FormEvent } from "react";
import { MessageSquare, Send, Sparkles } from "lucide-react";
import { meetingsApi } from "@/lib/api";

interface QACitation {
  speaker: string;
  text: string;
  startTimeMs: number;
}

interface MeetingQACardProps {
  meetingId: string;
  hasSegments: boolean;
  hasAudio: boolean;
  onSeekToMs: (ms: number) => void;
}

function formatMs(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function MeetingQACard({
  meetingId,
  hasSegments,
  hasAudio,
  onSeekToMs,
}: MeetingQACardProps) {
  const [question, setQuestion] = useState("");
  const [asking, setAsking] = useState(false);
  const [answer, setAnswer] = useState<string | null>(null);
  const [citations, setCitations] = useState<QACitation[]>([]);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmed = question.trim();
    if (!trimmed || asking) return;

    setAsking(true);
    setError(null);
    try {
      const res = await meetingsApi.askQuestion(meetingId, trimmed);
      setAnswer(res.answer);
      setCitations(res.citations ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to answer question");
    } finally {
      setAsking(false);
    }
  }

  return (
    <div className="border border-stone-200 bg-white rounded-2xl p-5 shadow-xs space-y-3">
      <div className="flex items-center gap-2">
        <Sparkles className="h-4 w-4 text-orange-600" />
        <h2 className="font-semibold text-stone-900">Ask AI about this meeting</h2>
      </div>

      <form onSubmit={handleSubmit} className="flex gap-2">
        <input
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          disabled={!hasSegments || asking}
          placeholder={
            hasSegments
              ? "e.g. What did the team decide about the launch date?"
              : "Transcript required before asking questions"
          }
          className="flex-1 rounded-xl border border-stone-200 px-3 py-2 text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-orange-500/30 focus:border-orange-500 disabled:bg-stone-50"
        />
        <button
          type="submit"
          disabled={!hasSegments || asking || question.trim().length < 2}
          className="inline-flex items-center gap-1.5 rounded-xl bg-orange-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-orange-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
        >
          <Send className="h-3.5 w-3.5" />
          {asking ? "Thinking..." : "Ask"}
        </button>
      </form>

      {error && (
        <p className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
          {error}
        </p>
      )}

      {answer && (
        <div className="rounded-xl bg-stone-50 border border-stone-200 p-3.5 space-y-2.5">
          <p className="text-sm text-stone-800 whitespace-pre-line leading-relaxed">{answer}</p>
          {citations.length > 0 && (
            <div className="pt-2 border-t border-stone-200 space-y-1.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-stone-500 flex items-center gap-1">
                <MessageSquare className="h-3 w-3" /> Citations
              </p>
              <div className="space-y-1">
                {citations.map((c, idx) => (
                  <div key={idx} className="text-xs text-stone-600 flex items-start gap-2">
                    <button
                      type="button"
                      disabled={!hasAudio}
                      onClick={() => onSeekToMs(c.startTimeMs)}
                      className="shrink-0 font-mono text-[11px] text-orange-600 hover:underline disabled:no-underline disabled:text-stone-400"
                    >
                      [{formatMs(c.startTimeMs)}]
                    </button>
                    <span>
                      <strong className="text-stone-800">{c.speaker}:</strong> {c.text}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
