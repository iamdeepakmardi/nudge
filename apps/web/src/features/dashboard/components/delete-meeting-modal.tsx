"use client";

import { useEffect } from "react";
import { Spinner } from "@/components/ui/ui";
import { DashboardMeeting } from "../types";

interface DeleteMeetingModalProps {
  target: DashboardMeeting | null;
  deleting: boolean;
  onCancel: () => void;
  onConfirm: (meetingId: string) => void;
}

export function DeleteMeetingModal({
  target,
  deleting,
  onCancel,
  onConfirm,
}: DeleteMeetingModalProps) {
  useEffect(() => {
    if (!target) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !deleting) onCancel();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [target, deleting, onCancel]);

  if (!target) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="delete-meeting-title"
      className="fixed inset-0 z-50 bg-stone-900/40 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150"
      onClick={() => {
        if (!deleting) onCancel();
      }}
    >
      <div
        className="w-full max-w-md border border-stone-200 bg-white rounded-2xl p-6 space-y-4 shadow-xl animate-in zoom-in-95 fade-in duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id="delete-meeting-title" className="text-lg font-semibold text-stone-900">
          Delete Meeting?
        </h2>
        <p className="text-sm text-stone-600 leading-relaxed">
          Are you sure you want to delete{" "}
          <span className="text-stone-900 font-semibold">{target.title}</span>? This will
          permanently remove the meeting, transcript, action items, and any S3 audio recording.
        </p>
        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={deleting}
            className="px-4 py-2 rounded-lg text-sm font-medium bg-white border border-stone-200 hover:bg-stone-50 text-stone-700 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => onConfirm(target.id)}
            disabled={deleting}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm bg-red-600 hover:bg-red-700 text-white font-medium disabled:opacity-50 cursor-pointer"
          >
            {deleting && <Spinner />}
            {deleting ? "Deleting..." : "Delete Permanently"}
          </button>
        </div>
      </div>
    </div>
  );
}
