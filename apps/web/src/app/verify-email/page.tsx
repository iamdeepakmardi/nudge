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
    <div className="min-h-screen bg-stone-50 text-stone-900 flex items-center justify-center p-6">
      <div className="w-full max-w-sm border border-stone-200 bg-white rounded-2xl p-8 text-center space-y-4 shadow-sm">
        <div className="flex items-center justify-center gap-2.5 font-semibold text-xl">
          <span className="h-8 w-8 rounded-lg bg-orange-600 text-white flex items-center justify-center shadow-xs">
            <Mic className="h-4 w-4" />
          </span>
          <span>Nudge</span>
        </div>

        {status === "verifying" && (
          <p className="text-sm text-stone-500">Verifying your email address...</p>
        )}

        {status === "success" && (
          <div className="space-y-3">
            <CheckCircle2 className="h-10 w-10 text-emerald-600 mx-auto" />
            <p className="text-sm text-emerald-700 font-medium">{message}</p>
            <Link
              href="/dashboard"
              className="inline-block w-full bg-orange-600 hover:bg-orange-700 text-white font-medium py-2.5 px-4 rounded-lg text-sm transition-colors"
            >
              Go to Dashboard
            </Link>
          </div>
        )}

        {status === "error" && (
          <div className="space-y-3">
            <XCircle className="h-10 w-10 text-red-600 mx-auto" />
            <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
              {message}
            </p>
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
            <label className="block text-xs font-medium text-stone-700">Verification Token</label>
            <input
              type="text"
              required
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder="Paste verification token"
              className="w-full px-3 py-2 bg-white border border-stone-200 rounded-lg text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-500/15"
            />
            <button
              type="submit"
              className="w-full bg-orange-600 hover:bg-orange-700 text-white font-medium py-2.5 px-4 rounded-lg text-sm shadow-xs transition-colors cursor-pointer"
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
        <div className="min-h-screen bg-stone-50 text-stone-500 flex items-center justify-center text-sm">
          Loading...
        </div>
      }
    >
      <VerifyEmailContent />
    </Suspense>
  );
}
