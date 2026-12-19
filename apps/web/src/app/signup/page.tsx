"use client";

import { SubmitEvent, Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, Mic } from "lucide-react";
import { Spinner } from "@/components/ui/ui";
import { ApiError, saveAuthTokens } from "@/lib/api/client";
import { authApi } from "@/features/auth/api";
import { workspacesApi } from "@/features/workspaces/api";

function SignupContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const inviteToken = searchParams.get("invite") ?? "";
  const invitedEmail = searchParams.get("email") ?? "";

  const [name, setName] = useState("");
  const [email, setEmail] = useState(invitedEmail);
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const data = await authApi.signup({ name, email, password });
      saveAuthTokens(data.token, data.refreshToken);
      if (inviteToken) {
        await workspacesApi.acceptInvite(inviteToken).catch(() => {});
      }
      router.push("/dashboard");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not reach API server");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-stone-50 text-stone-900 flex flex-col items-center justify-center p-6 relative">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-80 bg-[radial-gradient(ellipse_60%_50%_at_50%_0%,rgba(234,88,12,0.08),transparent)]"
      />
      <div className="w-full max-w-sm relative">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-stone-500 hover:text-stone-900 mb-4 transition-colors"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to home
        </Link>
        <div className="border border-stone-200 bg-white rounded-2xl p-8 shadow-sm">
          <div className="flex items-center justify-center gap-2.5 font-semibold text-xl mb-2">
            <span className="h-8 w-8 rounded-lg bg-orange-600 text-white flex items-center justify-center shadow-xs">
              <Mic className="h-4 w-4" />
            </span>
            <span>Motivecho</span>
          </div>
          <p className="text-sm text-stone-500 text-center mb-6">
            {inviteToken ? "Create your account to join the workspace" : "Create your account"}
          </p>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="signup-name" className="block text-xs font-medium text-stone-700 mb-1.5">Name</label>
              <input
                id="signup-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Alex Rivera"
                className="w-full px-3 py-2 bg-white border border-stone-200 rounded-lg text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-500/15"
              />
            </div>
            <div>
              <label htmlFor="signup-email" className="block text-xs font-medium text-stone-700 mb-1.5">Email</label>
              <input
                id="signup-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@company.com"
                className="w-full px-3 py-2 bg-white border border-stone-200 rounded-lg text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-500/15"
              />
            </div>
            <div>
              <label htmlFor="signup-password" className="block text-xs font-medium text-stone-700 mb-1.5">Password</label>
              <input
                id="signup-password"
                type="password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Min 8 characters"
                className="w-full px-3 py-2 bg-white border border-stone-200 rounded-lg text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-500/15"
              />
            </div>

            {error && (
              <p role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2 animate-in fade-in duration-150">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full inline-flex items-center justify-center gap-2 bg-orange-600 hover:bg-orange-700 disabled:opacity-50 text-white font-medium py-2.5 px-4 rounded-lg text-sm shadow-xs transition-colors cursor-pointer"
            >
              {loading && <Spinner />}
              {loading ? "Creating account..." : "Create account"}
            </button>
          </form>

          <p className="text-xs text-stone-500 text-center mt-6">
            Already have an account?{" "}
            <Link href="/login" className="text-orange-600 hover:text-orange-700 font-medium hover:underline">
              Sign in
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}

export default function SignupPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-stone-50 text-stone-500 flex items-center justify-center text-sm">
          Loading...
        </div>
      }
    >
      <SignupContent />
    </Suspense>
  );
}
