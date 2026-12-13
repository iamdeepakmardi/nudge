"use client";

import { useState } from "react";
import Link from "next/link";
import { ExternalLink, Sparkles } from "lucide-react";
import { Spinner } from "@/components/ui/ui";
import { useAskWorkspaceQA } from "@/features/workspaces/hooks/use-workspaces";
import type { WorkspaceQAResponse } from "@/features/workspaces/types";
import { formatTimeMs } from "@/features/meetings/types";
import { ApiError } from "@/lib/api/client";

interface WorkspaceQACardProps {
  workspaceId: string | null | undefined;
  workspaceName?: string;
}

export function WorkspaceQACard({ workspaceId, workspaceName }: WorkspaceQACardProps) {
  const [question, setQuestion] = useState("");
  const [result, setResult] = useState<WorkspaceQAResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const qaMutation = useAskWorkspaceQA(workspaceId);
  const loading = qaMutation.isPending;

  if (!workspaceId) return null;

  async function handleAsk(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = question.trim();
    if (trimmed.length < 2) return;
    setError(null);
    try {
      const data = await qaMutation.mutateAsync(trimmed);
      setResult(data);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to answer question.");
    }
  }

  return (
    <div className="mb-6 border border-stone-200 bg-white rounded-2xl p-5 shadow-xs">
      <div className="flex items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-orange-600" />
          <h2 className="font-semibold text-stone-900 text-sm">
            Ask Motivecho{workspaceName ? ` · ${workspaceName}` : ""}
          </h2>
        </div>
        <span className="text-xs text-stone-400">Cross-meeting AI search</span>
      </div>

      <form onSubmit={handleAsk} className="flex flex-col sm:flex-row gap-2">
        <input
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          disabled={loading}
          placeholder="Ask across all meetings in this workspace (e.g. What did we decide on pricing?)"
          className="flex-1 rounded-xl border border-stone-200 px-3 py-2 text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-orange-500/30 focus:border-orange-500 disabled:bg-stone-50"
        />
        <button
          type="submit"
          disabled={loading || question.trim().length < 2}
          className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-orange-600 hover:bg-orange-700 disabled:opacity-50 text-white text-sm font-medium px-4 py-2 transition-colors cursor-pointer shrink-0"
        >
          {loading && <Spinner className="h-3.5 w-3.5" />}
          {loading ? "Thinking..." : "Ask"}
        </button>
      </form>

      {error && <p className="text-xs text-red-600 mt-2">{error}</p>}

      {result && (
        <div className="mt-4 space-y-3 border-t border-stone-100 pt-3">
          <p className="text-sm text-stone-800 whitespace-pre-wrap leading-relaxed">
            {result.answer}
          </p>
          {result.citations.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-[11px] font-medium uppercase tracking-wider text-stone-400">
                Sources
              </p>
              <div className="space-y-1">
                {result.citations.map((c, idx) => (
                  <div
                    key={idx}
                    className="flex items-start justify-between gap-2 text-xs text-stone-600 bg-stone-50 rounded-lg px-2.5 py-1.5"
                  >
                    <span>
                      <span className="font-semibold text-stone-800">{c.speaker}</span>:{" "}
                      {c.text}
                    </span>
                    {c.meetingId ? (
                      <Link
                        href={`/meeting/${c.meetingId}`}
                        className="inline-flex items-center gap-1 font-mono text-orange-600 hover:text-orange-700 hover:underline shrink-0"
                      >
                        {formatTimeMs(c.startTimeMs)}
                        <ExternalLink className="h-3 w-3" />
                      </Link>
                    ) : (
                      <span className="font-mono text-stone-400 shrink-0">
                        {formatTimeMs(c.startTimeMs)}
                      </span>
                    )}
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
