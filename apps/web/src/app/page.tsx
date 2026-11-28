import Link from "next/link";
import { Mic, Sparkles, Search, Zap } from "lucide-react";

export default function LandingPage() {
  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 flex flex-col">
      <header className="border-b border-zinc-800 px-6 h-16 flex items-center justify-between max-w-6xl w-full mx-auto">
        <div className="flex items-center gap-2 font-semibold text-lg">
          <Mic className="h-5 w-5 text-indigo-400" />
          <span>Clarity AI</span>
        </div>
        <div className="flex items-center gap-3">
          <Link href="/login" className="text-sm text-zinc-300 hover:text-white px-3 py-1.5">
            Sign in
          </Link>
          <Link
            href="/dashboard"
            className="text-sm bg-indigo-600 hover:bg-indigo-500 text-white px-4 py-2 rounded-md font-medium"
          >
            Open Dashboard
          </Link>
        </div>
      </header>

      <main className="flex-1 flex flex-col items-center justify-center text-center px-6 py-20 max-w-4xl mx-auto">
        <span className="text-xs uppercase tracking-widest text-indigo-400 font-medium mb-4">
          AI Meeting Intelligence
        </span>
        <h1 className="text-4xl sm:text-6xl font-bold tracking-tight mb-6">
          Never take meeting notes again.
        </h1>
        <p className="text-zinc-400 text-lg max-w-2xl mb-10">
          Clarity AI joins your Zoom and Google Meet calls, transcribes speech in real time, and
          extracts summaries, action items, and decisions automatically.
        </p>
        <div className="flex flex-wrap gap-4 justify-center mb-16">
          <Link
            href="/login"
            className="bg-indigo-600 hover:bg-indigo-500 text-white px-6 py-3 rounded-md font-medium"
          >
            Get Started Free
          </Link>
          <Link
            href="/dashboard"
            className="border border-zinc-700 hover:bg-zinc-900 text-zinc-200 px-6 py-3 rounded-md font-medium"
          >
            View Demo Dashboard
          </Link>
        </div>

        <div className="grid sm:grid-cols-3 gap-6 text-left w-full">
          <div className="p-5 rounded-lg border border-zinc-800 bg-zinc-900/50">
            <Zap className="h-5 w-5 text-indigo-400 mb-3" />
            <h3 className="font-semibold mb-1">Live Transcription</h3>
            <p className="text-sm text-zinc-400">
              Sub-500ms WebSocket streaming with speaker diarization.
            </p>
          </div>
          <div className="p-5 rounded-lg border border-zinc-800 bg-zinc-900/50">
            <Sparkles className="h-5 w-5 text-indigo-400 mb-3" />
            <h3 className="font-semibold mb-1">AI Summaries & Actions</h3>
            <p className="text-sm text-zinc-400">
              Structured decisions, owners, and deadlines extracted automatically.
            </p>
          </div>
          <div className="p-5 rounded-lg border border-zinc-800 bg-zinc-900/50">
            <Search className="h-5 w-5 text-indigo-400 mb-3" />
            <h3 className="font-semibold mb-1">Instant Search</h3>
            <p className="text-sm text-zinc-400">
              Full-text search across every past meeting and transcript.
            </p>
          </div>
        </div>
      </main>
    </div>
  );
}
