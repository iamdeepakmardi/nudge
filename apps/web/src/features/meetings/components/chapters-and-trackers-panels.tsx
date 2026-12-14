"use client";

import type { SmartChapter, TopicMatch } from "@motivecho/types";
import { ListOrdered, Tag } from "lucide-react";
import { formatTimeMs } from "../types";

export function SmartChaptersPanel({
  chapters,
  hasAudio,
  onSeekToMs,
}: {
  chapters: SmartChapter[];
  hasAudio: boolean;
  onSeekToMs: (ms: number) => void;
}) {
  if (!chapters.length) return null;

  return (
    <div className="border border-stone-200 bg-white rounded-2xl p-5 shadow-xs">
      <div className="flex items-center gap-2 mb-3">
        <ListOrdered className="h-4 w-4 text-orange-600" />
        <h2 className="font-semibold text-stone-900">Smart Chapters</h2>
      </div>
      <div className="space-y-2.5">
        {chapters.map((ch, idx) => (
          <div
            key={`${ch.title}-${idx}`}
            className="rounded-xl border border-stone-100 bg-stone-50/70 p-3"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-medium text-stone-900">{ch.title}</span>
              <button
                type="button"
                disabled={!hasAudio}
                onClick={() => onSeekToMs(ch.startTimeMs)}
                className="text-xs font-mono px-2 py-0.5 rounded-md bg-white border border-stone-200 text-stone-600 hover:text-orange-700 hover:border-orange-300 disabled:opacity-60 cursor-pointer"
              >
                {formatTimeMs(ch.startTimeMs)}
              </button>
            </div>
            <p className="text-xs text-stone-600 mt-1">{ch.summary}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

export function TopicTrackersPanel({
  topicMatches,
  hasAudio,
  onSeekToMs,
}: {
  topicMatches: TopicMatch[];
  hasAudio: boolean;
  onSeekToMs: (ms: number) => void;
}) {
  const matched = topicMatches.filter((t) => t.count > 0);
  if (!matched.length) return null;

  return (
    <div className="border border-stone-200 bg-white rounded-2xl p-5 shadow-xs">
      <div className="flex items-center gap-2 mb-3">
        <Tag className="h-4 w-4 text-orange-600" />
        <h2 className="font-semibold text-stone-900">Topic Trackers</h2>
      </div>
      <div className="space-y-3">
        {matched.map((tracker) => (
          <div key={tracker.trackerId} className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-stone-800">
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: tracker.color }}
                />
                {tracker.name}
              </span>
              <span className="text-xs text-stone-500">{tracker.count} mentions</span>
            </div>
            <div className="space-y-1">
              {tracker.matches.slice(0, 5).map((m, idx) => (
                <button
                  key={`${tracker.trackerId}-${idx}`}
                  type="button"
                  disabled={!hasAudio}
                  onClick={() => onSeekToMs(m.startTimeMs)}
                  className="w-full text-left rounded-lg border border-stone-100 bg-stone-50/70 hover:bg-orange-50/60 px-2.5 py-1.5 text-xs text-stone-700 transition-colors cursor-pointer disabled:cursor-default"
                >
                  <span className="font-mono text-stone-400 mr-1.5">
                    {formatTimeMs(m.startTimeMs)}
                  </span>
                  <span className="font-medium text-stone-900">{m.speaker}:</span> {m.text}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
