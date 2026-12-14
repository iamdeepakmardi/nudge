"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, CheckCircle2, Mic, Users, XCircle } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { Spinner } from "@/components/ui/ui";
import { ApiError } from "@/lib/api/client";
import { queryKeys } from "@/lib/query-keys";
import { useCurrentUser } from "@/features/auth/hooks/use-auth";
import { workspacesApi } from "@/features/workspaces/api";

function InviteContent() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const searchParams = useSearchParams();
  const token = searchParams.get("token") ?? searchParams.get("invite") ?? "";
  const email = searchParams.get("email") ?? "";

  const userQuery = useCurrentUser(Boolean(token));
  const hasSession = Boolean(userQuery.data?.user);
  const checkingSession = Boolean(token) && userQuery.isLoading;

  const [status, setStatus] = useState<"idle" | "accepted" | "error">("idle");
  const [error, setError] = useState("");
  const startedRef = useRef(false);

  useEffect(() => {
    if (!hasSession || !token || startedRef.current) return;
    startedRef.current = true;
    let cancelled = false;
    workspacesApi
      .acceptInvite(token)
      .then(() => {
        if (!cancelled) {
          void queryClient.invalidateQueries({ queryKey: queryKeys.workspaces.all });
          setStatus("accepted");
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setStatus("error");
          setError(
            err instanceof ApiError
              ? err.message
              : "Could not accept workspace invitation."
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [hasSession, token, queryClient]);

  const inviteQuery = `token=${encodeURIComponent(token)}${
    email ? `&email=${encodeURIComponent(email)}` : ""
  }`;
  const loginHref = `/login?redirect=${encodeURIComponent(`/invite?${inviteQuery}`)}`;
  const signupHref = `/signup?invite=${encodeURIComponent(token)}${
    email ? `&email=${encodeURIComponent(email)}` : ""
  }`;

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
        <div className="border border-stone-200 bg-white rounded-2xl p-8 shadow-sm text-center">
          <div className="flex items-center justify-center gap-2.5 font-semibold text-xl mb-3">
            <span className="h-8 w-8 rounded-lg bg-orange-600 text-white flex items-center justify-center shadow-xs">
              <Mic className="h-4 w-4" />
            </span>
            <span>Motivecho</span>
          </div>

          {!token ? (
            <>
              <XCircle className="h-9 w-9 text-red-500 mx-auto mb-3" />
              <h1 className="text-base font-semibold text-stone-900 mb-1">
                Missing invitation token
              </h1>
              <p className="text-sm text-stone-500 mb-6">
                Open the full invitation link from your email to join the workspace.
              </p>
              <Link
                href="/dashboard"
                className="inline-flex items-center justify-center w-full py-2.5 px-4 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-sm font-medium transition-colors"
              >
                Go to Dashboard
              </Link>
            </>
          ) : checkingSession ? (
            <div className="py-4">
              <Spinner className="h-7 w-7 text-orange-600 mx-auto mb-3" />
              <p className="text-sm text-stone-600">Checking your session...</p>
            </div>
          ) : !hasSession ? (
            <>
              <Users className="h-9 w-9 text-orange-600 mx-auto mb-3" />
              <h1 className="text-base font-semibold text-stone-900 mb-1">
                You&apos;re invited to a workspace
              </h1>
              <p className="text-sm text-stone-500 mb-6">
                {email
                  ? `Sign in or create an account as ${email} to accept this invitation.`
                  : "Sign in or create an account to accept this workspace invitation."}
              </p>
              <div className="space-y-2.5">
                <Link
                  href={loginHref}
                  className="inline-flex items-center justify-center w-full py-2.5 px-4 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-sm font-medium transition-colors"
                >
                  Sign in to accept
                </Link>
                <Link
                  href={signupHref}
                  className="inline-flex items-center justify-center w-full py-2.5 px-4 rounded-lg bg-stone-100 hover:bg-stone-200 text-stone-800 text-sm font-medium transition-colors"
                >
                  Create account to join
                </Link>
              </div>
            </>
          ) : status === "idle" ? (
            <div className="py-4">
              <Spinner className="h-7 w-7 text-orange-600 mx-auto mb-3" />
              <p className="text-sm text-stone-600">Accepting workspace invitation...</p>
            </div>
          ) : status === "accepted" ? (
            <>
              <CheckCircle2 className="h-9 w-9 text-emerald-600 mx-auto mb-3" />
              <h1 className="text-base font-semibold text-stone-900 mb-1">
                Workspace joined!
              </h1>
              <p className="text-sm text-stone-500 mb-6">
                You now have access to the shared workspace and its meetings.
              </p>
              <button
                type="button"
                onClick={() => router.push("/dashboard")}
                className="w-full py-2.5 px-4 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-sm font-medium transition-colors cursor-pointer"
              >
                Open Dashboard
              </button>
            </>
          ) : (
            <>
              <XCircle className="h-9 w-9 text-red-500 mx-auto mb-3" />
              <h1 className="text-base font-semibold text-stone-900 mb-1">
                Could not accept invitation
              </h1>
              <p className="text-sm text-red-600 mb-6">{error}</p>
              <Link
                href="/dashboard"
                className="inline-flex items-center justify-center w-full py-2.5 px-4 rounded-lg bg-stone-900 hover:bg-stone-800 text-white text-sm font-medium transition-colors"
              >
                Go to Dashboard
              </Link>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export default function InvitePage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-stone-50 flex items-center justify-center">
          <Spinner className="h-6 w-6 text-orange-600" />
        </div>
      }
    >
      <InviteContent />
    </Suspense>
  );
}
