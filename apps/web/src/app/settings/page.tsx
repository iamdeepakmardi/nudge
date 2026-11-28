"use client";

import { useState } from "react";
import { AppShell } from "@/components/app-shell";

export default function SettingsPage() {
  const [slackEnabled, setSlackEnabled] = useState(true);
  const [notionEnabled, setNotionEnabled] = useState(false);

  return (
    <AppShell>
      <h1 className="text-2xl font-bold mb-1">Integrations</h1>
      <p className="text-sm text-zinc-400 mb-6">
        Automatically push meeting summaries and action items after each call.
      </p>

      <div className="space-y-4 max-w-xl">
        <div className="p-4 rounded-lg border border-zinc-800 bg-zinc-900/40 flex items-center justify-between">
          <div>
            <h2 className="font-medium">Slack</h2>
            <p className="text-xs text-zinc-400">Post summaries to #meeting-notes</p>
          </div>
          <button
            onClick={() => setSlackEnabled((v) => !v)}
            className={`px-3 py-1.5 rounded-md text-xs font-medium border ${
              slackEnabled
                ? "bg-indigo-600 border-indigo-500 text-white"
                : "bg-zinc-900 border-zinc-700 text-zinc-400"
            }`}
          >
            {slackEnabled ? "Connected" : "Connect"}
          </button>
        </div>

        <div className="p-4 rounded-lg border border-zinc-800 bg-zinc-900/40 flex items-center justify-between">
          <div>
            <h2 className="font-medium">Notion</h2>
            <p className="text-xs text-zinc-400">Create a Notion page per meeting</p>
          </div>
          <button
            onClick={() => setNotionEnabled((v) => !v)}
            className={`px-3 py-1.5 rounded-md text-xs font-medium border ${
              notionEnabled
                ? "bg-indigo-600 border-indigo-500 text-white"
                : "bg-zinc-900 border-zinc-700 text-zinc-400"
            }`}
          >
            {notionEnabled ? "Connected" : "Connect"}
          </button>
        </div>
      </div>
    </AppShell>
  );
}
