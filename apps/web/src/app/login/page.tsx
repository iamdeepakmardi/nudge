import Link from "next/link";
import { Mic } from "lucide-react";

export default function LoginPage() {
  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 flex items-center justify-center p-6">
      <div className="w-full max-w-sm border border-zinc-800 bg-zinc-900/60 rounded-xl p-8 text-center">
        <div className="flex items-center justify-center gap-2 font-semibold text-xl mb-2">
          <Mic className="h-6 w-6 text-indigo-400" />
          <span>Clarity AI</span>
        </div>
        <p className="text-sm text-zinc-400 mb-8">
          Sign in to sync your Google Calendar and auto-join meetings.
        </p>

        <Link
          href="/dashboard"
          className="w-full inline-flex items-center justify-center gap-2 bg-white text-zinc-950 hover:bg-zinc-200 font-medium py-2.5 px-4 rounded-md text-sm transition-colors"
        >
          Continue with Google
        </Link>

        <p className="text-xs text-zinc-500 mt-6">
          Mock sign-in for Phase 2. Real OAuth2 + NextAuth will be wired in Phase 11.
        </p>
      </div>
    </div>
  );
}
