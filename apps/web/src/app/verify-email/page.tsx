"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { CheckCircle2, Mic, XCircle } from "lucide-react";
import { API_URL } from "@/lib/api";

function VerifyEmailContent() {
  const searchParams = useSearchParams();
  const tokenParam = searchParams.get("token") ?? "";
  const [token, setToken] = useState(tokenParam);
  const [status, setStatus] = useState<"idle" | "verifying" | "success" | "error">(
    tokenParam ? "verifying" : "idle"
  );
  const [message, setMessage] = useState("");

  async function verify(rawToken: string) {
    setStatus("verifying");
    setMessage("");
    try {
      const res = await fetch(`${API_URL}/auth/verify-email`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: rawToken }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setStatus("error");
        setMessage(data.error ?? "Verification failed");
        return;
      }
      setStatus("success");
      setMessage("Your email has been verified.");
    } catch {
      setStatus("error");
      setMessage("Could not reach API server");
    }
  }

  useEffect(() => {
    if (tokenParam) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      void verify(tokenParam);
    }
  }, [tokenParam]);

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 flex items-center justify-center p-6">
      <div className="w-full max-w-sm border border-zinc-800 bg-zinc-900/60 rounded-xl p-8 text-center space-y-4">
        <div className="flex items-center justify-center gap-2 font-semibold text-xl">
          <Mic className="h-6 w-6 text-indigo-400" />
          <span>Nudge</span>
        </div>

        {status === "verifying" && (
          <p className="text-sm text-zinc-400">Verifying your email address...</p>
        )}

        {status === "success" && (
          <div className="space-y-3">
            <CheckCircle2 className="h-10 w-10 text-emerald-400 mx-auto" />
            <p className="text-sm text-emerald-300">{message}</p>
            <Link
              href="/dashboard"
              className="inline-block w-full bg-indigo-600 hover:bg-indigo-500 text-white font-medium py-2.5 px-4 rounded-md text-sm"
            >
              Go to Dashboard
            </Link>
          </div>
        )}

        {status === "error" && (
          <div className="space-y-3">
            <XCircle className="h-10 w-10 text-red-400 mx-auto" />
            <p className="text-sm text-red-300">{message}</p>
          </div>
        )}

        {(status === "idle" || status === "error") && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (token.trim()) void verify(token.trim());
            }}
            className="space-y-3 text-left pt-2"
          >
            <label className="block text-xs text-zinc-400">Verification Token</label>
            <input
              type="text"
              required
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder="Paste verification token"
              className="w-full px-3 py-2 bg-zinc-950 border border-zinc-800 rounded-md text-sm focus:outline-none focus:border-indigo-500"
            />
            <button
              type="submit"
              className="w-full bg-indigo-600 hover:bg-indigo-500 text-white font-medium py-2.5 px-4 rounded-md text-sm"
            >
              Verify Email
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

export default function VerifyEmailPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-zinc-950 text-zinc-400 flex items-center justify-center text-sm">
          Loading...
        </div>
      }
    >
      <VerifyEmailContent />
    </Suspense>
  );
}
