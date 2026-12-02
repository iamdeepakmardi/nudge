"use client";

import { useState } from "react";
import { useCreateSeries, useDeleteSeries, useUpdateSeries } from "../hooks/use-meetings";
import { ApiError } from "@/lib/api/client";
import { Spinner } from "@/components/ui/ui";
import { CalendarClock, Trash2, X } from "lucide-react";
import type { MeetingSeries } from "../types";

const DAY_LABELS = [
  { value: 0, label: "Sun" },
  { value: 1, label: "Mon" },
  { value: 2, label: "Tue" },
  { value: 3, label: "Wed" },
  { value: 4, label: "Thu" },
  { value: 5, label: "Fri" },
  { value: 6, label: "Sat" },
];

const COMMON_TIMEZONES = [
  "Asia/Kolkata",
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "Europe/London",
  "Europe/Berlin",
  "Asia/Singapore",
  "Asia/Tokyo",
  "Australia/Sydney",
  "UTC",
];

interface SeriesScheduleModalProps {
  meetingId: string;
  defaultTitle: string;
  defaultMeetingUrl: string;
  series?: MeetingSeries | null;
  onClose: () => void;
}

export function SeriesScheduleModal({
  meetingId,
  defaultTitle,
  defaultMeetingUrl,
  series,
  onClose,
}: SeriesScheduleModalProps) {
  const isEditing = Boolean(series);
  const browserTz =
    typeof Intl !== "undefined"
      ? Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata"
      : "Asia/Kolkata";

  const [title, setTitle] = useState(series?.title ?? defaultTitle);
  const [meetingUrl, setMeetingUrl] = useState(series?.meetingUrl ?? defaultMeetingUrl);
  const [daysOfWeek, setDaysOfWeek] = useState<number[]>(
    series?.daysOfWeek ?? [1, 2, 3, 4, 5]
  );
  const [timeOfDay, setTimeOfDay] = useState(series?.timeOfDay ?? "09:30");
  const [timezone, setTimezone] = useState(series?.timezone ?? browserTz);
  const [autoJoin, setAutoJoin] = useState(series?.autoJoin ?? true);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const createSeries = useCreateSeries(meetingId);
  const updateSeries = useUpdateSeries(meetingId);
  const deleteSeries = useDeleteSeries(meetingId);

  const busy = createSeries.isPending || updateSeries.isPending || deleteSeries.isPending;

  const timezoneOptions = COMMON_TIMEZONES.includes(timezone)
    ? COMMON_TIMEZONES
    : [timezone, ...COMMON_TIMEZONES];

  function toggleDay(day: number) {
    setDaysOfWeek((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day].sort((a, b) => a - b)
    );
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (daysOfWeek.length === 0) {
      setError("Select at least one day of the week.");
      return;
    }
    setError(null);
    try {
      if (series) {
        await updateSeries.mutateAsync({
          seriesId: series.id,
          title: title.trim(),
          meetingUrl: meetingUrl.trim(),
          daysOfWeek,
          timeOfDay,
          timezone,
          autoJoin,
        });
      } else {
        await createSeries.mutateAsync({
          meetingId,
          title: title.trim(),
          meetingUrl: meetingUrl.trim(),
          daysOfWeek,
          timeOfDay,
          timezone,
          autoJoin,
        });
      }
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to save schedule.");
    }
  }

  async function handleDelete() {
    if (!series) return;
    setError(null);
    try {
      await deleteSeries.mutateAsync(series.id);
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to remove series.");
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-stone-900/40 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="series-modal-title"
    >
      <div className="w-full max-w-lg rounded-2xl border border-stone-200 bg-white p-6 shadow-xl">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <CalendarClock className="h-5 w-5 text-orange-600" />
            <h2 id="series-modal-title" className="text-lg font-semibold text-stone-900">
              {isEditing ? "Edit Recurring Schedule" : "Make Recurring Standup"}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="p-1 text-stone-400 hover:text-stone-700 rounded-lg cursor-pointer"
            aria-label="Close modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {error && (
          <p
            role="alert"
            className="mb-4 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2"
          >
            {error}
          </p>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-stone-700 mb-1">
              Series Title
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full px-3 py-2 bg-white border border-stone-200 rounded-lg text-sm text-stone-900 focus:outline-none focus:border-orange-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-stone-700 mb-1">
              Meeting URL
            </label>
            <input
              type="url"
              required
              value={meetingUrl}
              onChange={(e) => setMeetingUrl(e.target.value)}
              className="w-full px-3 py-2 bg-white border border-stone-200 rounded-lg text-sm text-stone-900 focus:outline-none focus:border-orange-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-stone-700 mb-1.5">
              Repeat Days
            </label>
            <div className="flex flex-wrap gap-1.5">
              {DAY_LABELS.map((day) => {
                const selected = daysOfWeek.includes(day.value);
                return (
                  <button
                    key={day.value}
                    type="button"
                    onClick={() => toggleDay(day.value)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                      selected
                        ? "bg-orange-600 text-white border-orange-600"
                        : "bg-stone-50 text-stone-600 border-stone-200 hover:bg-stone-100"
                    }`}
                  >
                    {day.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-stone-700 mb-1">
                Time
              </label>
              <input
                type="time"
                required
                value={timeOfDay}
                onChange={(e) => setTimeOfDay(e.target.value)}
                className="w-full px-3 py-2 bg-white border border-stone-200 rounded-lg text-sm text-stone-900 focus:outline-none focus:border-orange-500"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-stone-700 mb-1">
                Timezone
              </label>
              <select
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                className="w-full px-3 py-2 bg-white border border-stone-200 rounded-lg text-sm text-stone-900 focus:outline-none focus:border-orange-500"
              >
                {timezoneOptions.map((tz) => (
                  <option key={tz} value={tz}>
                    {tz}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <label className="flex items-center justify-between p-3 rounded-xl bg-stone-50 border border-stone-200 cursor-pointer">
            <div>
              <p className="text-sm font-medium text-stone-900">Auto-join bot</p>
              <p className="text-xs text-stone-500">
                Automatically create a session and dispatch the bot at the scheduled time.
              </p>
            </div>
            <input
              type="checkbox"
              checked={autoJoin}
              onChange={(e) => setAutoJoin(e.target.checked)}
              className="h-4 w-4 accent-orange-600 rounded"
            />
          </label>

          <div className="flex items-center justify-between pt-2">
            {isEditing ? (
              confirmDelete ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleDelete()}
                    disabled={busy}
                    className="inline-flex items-center gap-1.5 px-3 py-2 bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-xs font-medium rounded-lg cursor-pointer"
                  >
                    {deleteSeries.isPending && <Spinner className="h-3.5 w-3.5" />}
                    Confirm Stop
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    disabled={busy}
                    className="px-2.5 py-2 text-xs text-stone-600 hover:text-stone-900 cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  disabled={busy}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-red-600 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Stop Recurring
                </button>
              )
            ) : (
              <span />
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                disabled={busy}
                className="px-4 py-2 text-sm font-medium text-stone-600 hover:bg-stone-100 rounded-lg transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="inline-flex items-center gap-2 px-4 py-2 bg-orange-600 hover:bg-orange-700 disabled:opacity-50 text-white text-sm font-medium rounded-lg shadow-xs transition-colors cursor-pointer"
              >
                {(createSeries.isPending || updateSeries.isPending) && (
                  <Spinner className="h-4 w-4" />
                )}
                {isEditing ? "Save Schedule" : "Create Schedule"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
