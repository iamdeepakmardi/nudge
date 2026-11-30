"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { LayoutDashboard, Settings, Mic, LogOut, Building2, MailWarning } from "lucide-react";
import { apiFetch, clearAuthTokens } from "@/lib/api";
import { WorkspaceProvider, useWorkspace } from "@/components/workspace-context";

const NAV_ITEMS = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/settings", label: "Settings", icon: Settings },
];

interface AuthUser {
  id: string;
  name: string;
  email: string;
  plan: "free" | "pro" | "team";
  emailVerified?: boolean;
}

function WorkspaceSwitcher() {
  const { workspaces, activeWorkspaceId, setActiveWorkspaceId } = useWorkspace();

  if (workspaces.length === 0) return null;

  return (
    <div className="mb-5">
      <label className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-zinc-500 px-2 mb-1.5">
        <Building2 className="h-3 w-3" />
        Workspace
      </label>
      <select
        value={activeWorkspaceId ?? ""}
        onChange={(e) => setActiveWorkspaceId(e.target.value)}
        aria-label="Active workspace"
        className="w-full px-2.5 py-1.5 rounded-md bg-zinc-900 border border-zinc-800 text-xs text-zinc-200 focus:outline-none focus:border-indigo-500"
      >
        {workspaces.map((w) => (
          <option key={w.id} value={w.id}>
            {w.name}
          </option>
        ))}
      </select>
    </div>
  );
}

function AppShellInner({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [checking, setChecking] = useState(true);
  const [resending, setResending] = useState(false);
  const [verifyNotice, setVerifyNotice] = useState<string | null>(null);

  useEffect(() => {
    const token = localStorage.getItem("nudge_token");
    if (!token) {
      clearAuthTokens();
      router.replace("/login");
      return;
    }

    apiFetch("/auth/me")
      .then((res) => {
        if (!res.ok) throw new Error("Unauthorized");
        return res.json();
      })
      .then((data) => {
        setUser(data.user);
        setChecking(false);
      })
      .catch(() => {
        clearAuthTokens();
        router.replace("/login");
      });
  }, [router]);

  async function handleLogout() {
    const refreshToken = localStorage.getItem("nudge_refresh_token") ?? undefined;
    await apiFetch("/auth/logout", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken }),
    }).catch(() => {});
    clearAuthTokens();
    router.replace("/login");
  }

  async function resendVerification() {
    setResending(true);
    setVerifyNotice(null);
    try {
      const res = await apiFetch("/auth/resend-verification", { method: "POST" });
      if (res.ok) {
        setVerifyNotice("Verification email sent. Check your inbox.");
      } else {
        setVerifyNotice("Could not send verification email.");
      }
    } finally {
      setResending(false);
    }
  }

  if (checking) {
    return (
      <div className="min-h-screen bg-zinc-950 text-zinc-400 flex items-center justify-center text-sm">
        Checking session...
      </div>
    );
  }

  return (
    <WorkspaceProvider>
      <div className="min-h-screen flex bg-zinc-950 text-zinc-100">
        {/* Sidebar */}
        <aside className="w-60 border-r border-zinc-800 p-4 hidden md:flex flex-col justify-between">
          <div>
            <Link href="/" className="flex items-center gap-2 font-semibold text-lg px-2 py-1 mb-5">
              <Mic className="h-5 w-5 text-indigo-400" />
              <span>Nudge</span>
            </Link>
            <WorkspaceSwitcher />
            <nav className="space-y-1">
              {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
                const active = pathname.startsWith(href);
                return (
                  <Link
                    key={href}
                    href={href}
                    className={`flex items-center gap-2.5 px-3 py-2 rounded-md text-sm transition-colors ${
                      active
                        ? "bg-zinc-800 text-white font-medium"
                        : "text-zinc-400 hover:text-white hover:bg-zinc-900"
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    {label}
                  </Link>
                );
              })}
            </nav>
          </div>
          <div className="px-3 py-2 text-xs text-zinc-500 border-t border-zinc-800 capitalize">
            {user?.plan ?? "free"} Plan
          </div>
        </aside>

        {/* Main content */}
        <div className="flex-1 flex flex-col">
          <header className="h-14 border-b border-zinc-800 px-6 flex items-center justify-between">
            <span className="text-sm text-zinc-400 md:hidden font-semibold">Nudge</span>
            <div className="ml-auto flex items-center gap-3">
              <span className="text-xs px-2.5 py-1 rounded-full bg-indigo-500/10 text-indigo-300 border border-indigo-500/20">
                {user?.name}
              </span>
              <button
                onClick={handleLogout}
                className="inline-flex items-center gap-1.5 text-xs text-zinc-400 hover:text-white px-2 py-1 rounded-md hover:bg-zinc-900"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign out
              </button>
            </div>
          </header>
          {user && user.emailVerified === false && (
            <div className="bg-amber-500/10 border-b border-amber-500/20 px-6 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-200">
              <div className="flex items-center gap-2">
                <MailWarning className="h-4 w-4 text-amber-400 shrink-0" />
                <span>
                  Please verify your email address ({user.email}).
                  {verifyNotice && <span className="ml-2 text-emerald-300">{verifyNotice}</span>}
                </span>
              </div>
              <button
                onClick={() => void resendVerification()}
                disabled={resending}
                className="px-2.5 py-1 rounded bg-amber-500/20 hover:bg-amber-500/30 text-amber-100 font-medium disabled:opacity-50"
              >
                {resending ? "Sending..." : "Resend verification email"}
              </button>
            </div>
          )}
          <main className="flex-1 p-6 max-w-6xl w-full mx-auto">{children}</main>
        </div>
      </div>
    </WorkspaceProvider>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-zinc-950 text-zinc-400 flex items-center justify-center text-sm">
          Loading...
        </div>
      }
    >
      <AppShellInner>{children}</AppShellInner>
    </Suspense>
  );
}
