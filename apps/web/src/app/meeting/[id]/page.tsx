import { Suspense } from "react";
import { notFound } from "next/navigation";
import Link from "next/link";
import { AppShell } from "@/components/app-shell";
import { MOCK_MEETINGS } from "@/lib/mock-data";
import { ArrowLeft, CheckCircle2, Circle } from "lucide-react";

async function MeetingDetailContent({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const meeting = MOCK_MEETINGS.find((m) => m.id === id);
  if (!meeting) notFound();

  return (
    <AppShell>
      <Link
        href="/dashboard"
        className="inline-flex items-center gap-1.5 text-xs text-zinc-400 hover:text-white mb-4"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Back to Dashboard
      </Link>

      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold">{meeting.title}</h1>
          <p className="text-xs text-zinc-500 mt-1">{meeting.meetingUrl}</p>
        </div>
        <span className="text-xs px-3 py-1 rounded-full bg-zinc-800 border border-zinc-700 capitalize">
          {meeting.status}
        </span>
      </div>

      <div className="grid lg:grid-cols-3 gap-6">
        {/* Left 2 cols: Transcript */}
        <div className="lg:col-span-2 space-y-6">
          <section className="p-5 rounded-lg border border-zinc-800 bg-zinc-900/40">
            <h2 className="font-semibold mb-4">Transcript</h2>
            {meeting.transcript.length === 0 ? (
              <p className="text-sm text-zinc-500">No transcript segments yet.</p>
            ) : (
              <div className="space-y-4">
                {meeting.transcript.map((seg) => (
                  <div key={seg.id} className="text-sm">
                    <span className="font-semibold text-indigo-400 mr-2">{seg.speaker}:</span>
                    <span className="text-zinc-200">{seg.text}</span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Right col: Summary, Action Items, Speakers */}
        <div className="space-y-6">
          <section className="p-5 rounded-lg border border-zinc-800 bg-zinc-900/40">
            <h2 className="font-semibold mb-3">AI Summary</h2>
            <ul className="space-y-2 text-sm text-zinc-300 list-disc pl-4">
              {meeting.summary.map((point, i) => (
                <li key={i}>{point}</li>
              ))}
            </ul>
          </section>

          <section className="p-5 rounded-lg border border-zinc-800 bg-zinc-900/40">
            <h2 className="font-semibold mb-3">Action Items</h2>
            <div className="space-y-2.5">
              {meeting.actionItems.map((item) => (
                <div key={item.id} className="flex items-start gap-2 text-sm">
                  {item.done ? (
                    <CheckCircle2 className="h-4 w-4 text-emerald-400 mt-0.5 shrink-0" />
                  ) : (
                    <Circle className="h-4 w-4 text-zinc-500 mt-0.5 shrink-0" />
                  )}
                  <div>
                    <p className={item.done ? "line-through text-zinc-500" : "text-zinc-200"}>
                      {item.task}
                    </p>
                    <p className="text-xs text-zinc-500">
                      {item.owner} · Due {item.deadline}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="p-5 rounded-lg border border-zinc-800 bg-zinc-900/40">
            <h2 className="font-semibold mb-3">Speaker Breakdown</h2>
            <div className="space-y-2.5">
              {meeting.speakers.map((s) => (
                <div key={s.name}>
                  <div className="flex justify-between text-xs mb-1">
                    <span>{s.name}</span>
                    <span className="text-zinc-400">{s.percentage}%</span>
                  </div>
                  <div className="h-1.5 bg-zinc-800 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-indigo-500 rounded-full"
                      style={{ width: `${s.percentage}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </AppShell>
  );
}

export default function MeetingDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense fallback={<div className="p-6 text-sm text-zinc-400">Loading meeting...</div>}>
      <MeetingDetailContent params={params} />
    </Suspense>
  );
}
