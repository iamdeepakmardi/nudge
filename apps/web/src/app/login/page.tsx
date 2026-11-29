"use client";

import { SubmitEvent, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Mic } from "lucide-react";
import { API_URL, saveAuthTokens } from "@/lib/api";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(false);
  const [mode, setMode] = useState<"login" | "forgot" | "reset">("login");
  const [resetToken, setResetToken] = useState("");
  const [newPassword, setNewPassword] = useState("");

  async function handleSubmit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res = await fetch(`${API_URL}/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Login failed");
        return;
      }
      saveAuthTokens(data.token, data.refreshToken);
      router.push("/dashboard");
    } catch {
      setError("Could not reach API server");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 flex items-center justify-center p-6">
      <div className="w-full max-w-sm border border-zinc-800 bg-zinc-900/60 rounded-xl p-8">
        <div className="flex items-center justify-center gap-2 font-semibold text-xl mb-2">
          <Mic className="h-6 w-6 text-indigo-400" />
          <span>Nudge</span>
        </div>
        <p className="text-sm text-zinc-400 text-center mb-6">
          {mode === "login"
            ? "Sign in to your account"
            : mode === "forgot"
              ? "Request a password reset"
              : "Set a new password"}
        </p>

        {mode === "login" && (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs text-zinc-400 mb-1">Email</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@company.com"
                className="w-full px-3 py-2 bg-zinc-950 border border-zinc-800 rounded-md text-sm focus:outline-none focus:border-indigo-500"
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-400 mb-1">Password</label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full px-3 py-2 bg-zinc-950 border border-zinc-800 rounded-md text-sm focus:outline-none focus:border-indigo-500"
              />
            </div>

            {error && <p className="text-xs text-red-400">{error}</p>}
            {notice && <p className="text-xs text-emerald-400">{notice}</p>}

            <button
              type="submit"
              disabled={loading}
              className="w-full bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-medium py-2.5 px-4 rounded-md text-sm transition-colors"
            >
              {loading ? "Signing in..." : "Sign in"}
            </button>

            <div className="text-right">
              <button
                type="button"
                onClick={() => {
                  setError("");
                  setNotice("");
                  setMode("forgot");
                }}
                className="text-xs text-zinc-400 hover:text-indigo-400"
              >
                Forgot password?
              </button>
            </div>
          </form>
        )}

        {mode === "forgot" && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setError("");
              setNotice("");
              const res = await fetch(`${API_URL}/auth/forgot-password`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ email }),
              });
              const data = await res.json();
              if (!res.ok) {
                setError(data.error ?? "Failed to request reset");
                return;
              }
              if (data.resetToken) {
                setResetToken(data.resetToken);
                setNotice("Reset token generated. Enter your new password below.");
              } else {
                setNotice("If that email exists, a reset link has been sent.");
              }
              setMode("reset");
            }}
            className="space-y-4"
          >
            <div>
              <label className="block text-xs text-zinc-400 mb-1">Email</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-3 py-2 bg-zinc-950 border border-zinc-800 rounded-md text-sm"
              />
            </div>
            {error && <p className="text-xs text-red-400">{error}</p>}
            <button
              type="submit"
              className="w-full bg-indigo-600 hover:bg-indigo-500 text-white font-medium py-2.5 px-4 rounded-md text-sm"
            >
              Send reset token
            </button>
            <button
              type="button"
              onClick={() => setMode("login")}
              className="w-full text-xs text-zinc-400 hover:text-white"
            >
              Back to sign in
            </button>
          </form>
        )}

        {mode === "reset" && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setError("");
              const res = await fetch(`${API_URL}/auth/reset-password`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ token: resetToken, newPassword }),
              });
              const data = await res.json();
              if (!res.ok) {
                setError(data.error ?? "Reset failed");
                return;
              }
              setNotice("Password updated. You can now sign in.");
              setMode("login");
            }}
            className="space-y-4"
          >
            <div>
              <label className="block text-xs text-zinc-400 mb-1">Reset Token</label>
              <input
                type="text"
                required
                value={resetToken}
                onChange={(e) => setResetToken(e.target.value)}
                className="w-full px-3 py-2 bg-zinc-950 border border-zinc-800 rounded-md text-sm"
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-400 mb-1">New Password</label>
              <input
                type="password"
                required
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full px-3 py-2 bg-zinc-950 border border-zinc-800 rounded-md text-sm"
              />
            </div>
            {error && <p className="text-xs text-red-400">{error}</p>}
            {notice && <p className="text-xs text-emerald-400">{notice}</p>}
            <button
              type="submit"
              className="w-full bg-indigo-600 hover:bg-indigo-500 text-white font-medium py-2.5 px-4 rounded-md text-sm"
            >
              Reset password
            </button>
            <button
              type="button"
              onClick={() => setMode("login")}
              className="w-full text-xs text-zinc-400 hover:text-white"
            >
              Back to sign in
            </button>
          </form>
        )}

        <p className="text-xs text-zinc-500 text-center mt-6">
          Don&apos;t have an account?{" "}
          <Link href="/signup" className="text-indigo-400 hover:underline">
            Sign up
          </Link>
        </p>
      </div>
    </div>
  );
}
