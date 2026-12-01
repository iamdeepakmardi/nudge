"use client";

import { Users } from "lucide-react";

interface Participant {
  id: string;
  name: string;
  talkPct: number;
}

export function ParticipantsPanel({ participants }: { participants: Participant[] }) {
  return (
    <div className="border border-stone-200 bg-white rounded-2xl p-5 h-fit shadow-xs">
      <div className="flex items-center gap-2 font-semibold text-stone-900 mb-4">
        <span className="h-7 w-7 rounded-lg bg-orange-50 border border-orange-200/80 flex items-center justify-center">
          <Users className="h-3.5 w-3.5 text-orange-600" />
        </span>
        <h2>Participants</h2>
      </div>
      {participants.length === 0 ? (
        <p className="text-sm text-stone-500">No participant talk-time stats yet.</p>
      ) : (
        <div className="space-y-3.5">
          {participants.map((p) => (
            <div key={p.id}>
              <div className="flex justify-between text-xs mb-1.5">
                <span className="font-medium text-stone-800">{p.name}</span>
                <span className="text-stone-500 font-mono">{p.talkPct}%</span>
              </div>
              <div className="h-2 bg-stone-100 rounded-full overflow-hidden">
                <div
                  className="h-full bg-orange-600 rounded-full"
                  style={{ width: `${p.talkPct}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
