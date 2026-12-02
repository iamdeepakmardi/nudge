"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCreateSeriesOccurrence } from "../hooks/use-meetings";
import { ApiError } from "@/lib/api/client";
import { Spinner } from "@/components/ui/ui";
import { CalendarClock, Plus, Settings2 } from "lucide-react";
import type { MeetingSeries, SeriesOccurrence } from "../types";

const SHORT_DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function formatDaysSummary(days: number[]): string {
  const sorted = [...days].sort((a, b) => a - b);
  if (sorted.join(",") === "1,2,3,4,5") return "Mon–Fri";
  if (sorted.join(",") === "0,1,2,3,4,5,6") return "Daily";
  if (sorted.join(",") === "0,6") return "Weekends";
  return sorted.map((d) => SHORT_DAYS[d] ?? "").filter(Boolean).join(", ");
}

function formatShortTimezone(tz: string): string {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      timeZoneName: "short",
    }).formatToParts(new Date());
    return parts.find((p) => p.type === "timeZoneName")?.value ?? tz;
  } catch {
    return tz;
  }
}

function formatOccurrenceDate(occ: SeriesOccurrence): string {
  const raw = occ.occurrenceDate ?? occ.startedAt ?? occ.createdAt;
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return "Session";
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

interface SeriesBarProps {
  currentMeetingId: string;
  series: MeetingSeries;
  occurrences: SeriesOccurrence[];
  canEdit: boolean;
  onEditSchedule: () => void;
  onError: (msg: string | null) => void;
}

export function SeriesBar({
  currentMeetingId,
  series,
  occurrences,
  canEdit,
  onEditSchedule,
  onError,
}: SeriesBarProps) {
  const router = useRouter();
  const createOccurrence = useCreateSeriesOccurrence();

  async function handleNewSession() {
    onError(null);
    try {
      const { meeting } = await createOccurrence.mutateAsync({ seriesId: series.id });
      router.push(`/meeting/${meeting.id}`);
    } catch (err) {
      onError(err instanceof ApiError ? err.message : "Failed to start new session.");
    }
  }

  const scheduleSummary = `${formatDaysSummary(series.daysOfWeek)} · ${series.timeOfDay} ${formatShortTimezone(series.timezone)} · Auto-join ${series.autoJoin ? "ON" : "OFF"}`;

  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border border-orange-200/80 bg-orange-50/50 rounded-2xl px-4 py-3">
      <div className="flex flex-wrap items-center gap-2 min-w-0">
        <span className="inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded-full bg-white text-orange-700 border border-orange-200">
          <CalendarClock className="h-3.5 w-3.5" />
          {scheduleSummary}
        </span>

        {canEdit && (
          <button
            type="button"
            onClick={onEditSchedule}
            className="inline-flex items-center gap-1 text-xs font-medium text-stone-600 hover:text-orange-700 px-2 py-1 rounded-lg hover:bg-white transition-colors cursor-pointer"
          >
            <Settings2 className="h-3.5 w-3.5" />
            Edit Schedule
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {occurrences.length > 0 && (
          <div className="flex items-center gap-1 overflow-x-auto max-w-full">
            {occurrences.slice(0, 6).map((occ) => {
              const isCurrent = occ.id === currentMeetingId;
              return (
                <Link
                  key={occ.id}
                  href={`/meeting/${occ.id}`}
                  className={`px-2.5 py-1 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                    isCurrent
                      ? "bg-orange-600 text-white shadow-2xs"
                      : "bg-white text-stone-600 border border-stone-200 hover:border-orange-300 hover:text-orange-700"
                  }`}
                >
                  {formatOccurrenceDate(occ)}
                </Link>
              );
            })}
          </div>
        )}

        {canEdit && (
          <button
            type="button"
            onClick={() => void handleNewSession()}
            disabled={createOccurrence.isPending}
            className="inline-flex items-center gap-1 px-2.5 py-1 bg-white hover:bg-orange-600 text-orange-700 hover:text-white border border-orange-200 hover:border-orange-600 disabled:opacity-50 rounded-lg text-xs font-medium transition-colors cursor-pointer"
          >
            {createOccurrence.isPending ? (
              <Spinner className="h-3 w-3" />
            ) : (
              <Plus className="h-3.5 w-3.5" />
            )}
            New Session
          </button>
        )}
      </div>
    </div>
  );
}
