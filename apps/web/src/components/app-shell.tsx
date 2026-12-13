"use client";

import { Suspense, useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  LayoutDashboard,
  CheckSquare,
  Settings,
  Mic,
  LogOut,
  Building2,
  MailWarning,
  Menu,
  X,
} from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { Skeleton, Spinner } from "@/components/ui/ui";
import { useCurrentUser, useResendVerification } from "@/features/auth/hooks/use-auth";
import { authApi } from "@/features/auth/api";
import { clearAuthTokens } from "@/lib/api/client";
import { WorkspaceProvider, useWorkspace } from "@/features/workspaces/context";

const NAV_ITEMS = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/action-items", label: "Action Items", icon: CheckSquare },
  { href: "/settings", label: "Settings", icon: Settings },
];

function WorkspaceSwitcher() {
  const { workspaces, activeWorkspaceId, setActiveWorkspaceId, loading } = useWorkspace();

  if (loading && workspaces.length === 0) {
    return (
      <div className="mb-5 space-y-1.5">
        <Skeleton className="h-3 w-20 mx-2" />
        <Skeleton className="h-8 w-full" />
      </div>
    );
  }

  if (workspaces.length === 0) return null;

  return (
    <div className="mb-5">
      <label className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-stone-400 px-2 mb-1.5">
        <Building2 className="h-3 w-3" />
        Workspace
      </label>
      <select
        value={activeWorkspaceId ?? ""}
        onChange={(e) => setActiveWorkspaceId(e.target.value)}
        aria-label="Active workspace"
        className="w-full px-2.5 py-2 rounded-lg bg-stone-50 border border-stone-200 text-xs font-medium text-stone-800 focus:outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-500/15"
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

function SidebarContent({
  pathname,
  plan,
  onNavigate,
}: {
  pathname: string;
  plan?: string;
  onNavigate?: () => void;
}) {
  return (
    <>
      <div>
        <Link
          href="/"
          onClick={onNavigate}
          className="flex items-center gap-2.5 font-semibold text-lg px-2 py-1 mb-6 text-stone-900"
        >
          <span className="h-7 w-7 rounded-lg bg-orange-600 text-white flex items-center justify-center shadow-xs">
            <Mic className="h-4 w-4" />
          </span>
          <span>Motivecho</span>
        </Link>
        <WorkspaceSwitcher />
        <nav className="space-y-1">
          {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
            const active = pathname.startsWith(href);
            return (
              <Link
                key={href}
                href={href}
                onClick={onNavigate}
                className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm transition-colors ${
                  active
                    ? "bg-orange-50 text-orange-700 font-medium border border-orange-200/70"
                    : "text-stone-600 hover:text-stone-900 hover:bg-stone-100/80 border border-transparent"
                }`}
              >
                <Icon className={`h-4 w-4 ${active ? "text-orange-600" : "text-stone-400"}`} />
                {label}
              </Link>
            );
          })}
        </nav>
      </div>
      <div className="px-3 py-2.5 text-xs text-stone-500 border-t border-stone-200 flex items-center justify-between">
        <span className="capitalize font-medium text-stone-700">{plan ?? "free"} Plan</span>
        <span className="h-2 w-2 rounded-full bg-orange-500" />
      </div>
    </>
  );
}

const emptySubscribe = () => () => {};

function AppShellInner({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const queryClient = useQueryClient();
  const mounted = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );
  const hasToken = mounted && Boolean(localStorage.getItem("motivecho_token"));
  const { data: meData, isLoading, isError } = useCurrentUser(hasToken);
  const resendMutation = useResendVerification();
  const [verifyNotice, setVerifyNotice] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  const user = meData?.user ?? null;

  useEffect(() => {
    if (!mounted) return;
    if (!hasToken || isError) {
      clearAuthTokens();
      router.replace("/login");
    }
  }, [mounted, hasToken, isError, router]);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileMenuOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileMenuOpen]);

  async function handleLogout() {
    setLoggingOut(true);
    try {
      const refreshToken = localStorage.getItem("motivecho_refresh_token") ?? undefined;
      await authApi.logout(refreshToken).catch(() => {});
      clearAuthTokens();
      queryClient.clear();
      router.replace("/login");
    } finally {
      setLoggingOut(false);
    }
  }

  async function resendVerification() {
    setVerifyNotice(null);
    try {
      await resendMutation.mutateAsync();
      setVerifyNotice("Verification email sent. Check your inbox.");
    } catch {
      setVerifyNotice("Could not send verification email.");
    }
  }

  if (!mounted || !hasToken || isLoading || !user) {
    return (
      <div className="min-h-screen bg-stone-50 text-stone-500 flex flex-col items-center justify-center gap-3 text-sm">
        <div className="h-8 w-8 rounded-lg bg-orange-600 text-white flex items-center justify-center animate-pulse">
          <Mic className="h-4 w-4" />
        </div>
        <span>Checking session...</span>
      </div>
    );
  }

  const userInitial = (user?.name?.trim()?.[0] ?? "N").toUpperCase();

  return (
    <WorkspaceProvider>
      <div className="min-h-screen flex bg-stone-50/70 text-stone-900">
        {/* Desktop Sidebar */}
        <aside className="w-60 border-r border-stone-200 bg-white p-4 hidden md:flex flex-col justify-between sticky top-0 h-screen">
          <SidebarContent pathname={pathname} plan={user?.plan} />
        </aside>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Navigation menu"
            className="fixed inset-0 z-50 md:hidden flex"
          >
            <div
              className="fixed inset-0 bg-stone-900/30 backdrop-blur-xs animate-in fade-in duration-200"
              onClick={() => setMobileMenuOpen(false)}
            />
            <aside className="relative w-64 max-w-[80vw] bg-white border-r border-stone-200 p-4 flex flex-col justify-between z-10 shadow-xl animate-in slide-in-from-left duration-200">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close navigation"
                className="absolute top-4 right-4 p-1.5 rounded-lg text-stone-400 hover:text-stone-700 hover:bg-stone-100"
              >
                <X className="h-4 w-4" />
              </button>
              <SidebarContent
                pathname={pathname}
                plan={user?.plan}
                onNavigate={() => setMobileMenuOpen(false)}
              />
            </aside>
          </div>
        )}

        {/* Main content */}
        <div className="flex-1 flex flex-col min-w-0">
          <header className="h-14 border-b border-stone-200 bg-white/90 backdrop-blur-xs px-4 sm:px-6 flex items-center justify-between sticky top-0 z-30">
            <div className="flex items-center gap-2.5 md:hidden">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                aria-label="Open navigation"
                className="p-1.5 rounded-lg text-stone-600 hover:text-stone-900 hover:bg-stone-100"
              >
                <Menu className="h-5 w-5" />
              </button>
              <span className="text-sm font-semibold text-stone-900">Motivecho</span>
            </div>
            <div className="ml-auto flex items-center gap-3">
              <span className="inline-flex items-center gap-2 text-xs font-medium px-2.5 py-1 rounded-full bg-orange-50 text-orange-800 border border-orange-200">
                <span className="h-4 w-4 rounded-full bg-orange-600 text-white text-[10px] font-bold flex items-center justify-center">
                  {userInitial}
                </span>
                {user?.name}
              </span>
              <button
                onClick={handleLogout}
                disabled={loggingOut}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-stone-500 hover:text-stone-900 disabled:opacity-50 px-2.5 py-1.5 rounded-lg hover:bg-stone-100 transition-colors cursor-pointer"
              >
                {loggingOut ? <Spinner className="h-3.5 w-3.5" /> : <LogOut className="h-3.5 w-3.5" />}
                {loggingOut ? "Signing out..." : "Sign out"}
              </button>
            </div>
          </header>

          {user && user.emailVerified === false && (
            <div className="bg-amber-50 border-b border-amber-200 px-6 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900">
              <div className="flex items-center gap-2">
                <MailWarning className="h-4 w-4 text-amber-600 shrink-0" />
                <span>
                  Please verify your email address ({user.email}).
                  {verifyNotice && (
                    <span className="ml-2 font-medium text-emerald-700">{verifyNotice}</span>
                  )}
                </span>
              </div>
              <button
                onClick={() => void resendVerification()}
                disabled={resendMutation.isPending}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-amber-100 hover:bg-amber-200 text-amber-900 font-medium border border-amber-300/60 disabled:opacity-50 transition-colors cursor-pointer"
              >
                {resendMutation.isPending && <Spinner className="h-3 w-3" />}
                {resendMutation.isPending ? "Sending..." : "Resend verification email"}
              </button>
            </div>
          )}

          <main className="flex-1 p-4 sm:p-6 max-w-6xl w-full mx-auto animate-in fade-in duration-200">
            {children}
          </main>
        </div>
      </div>
    </WorkspaceProvider>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-stone-50 text-stone-500 flex items-center justify-center text-sm">
          Loading...
        </div>
      }
    >
      <AppShellInner>{children}</AppShellInner>
    </Suspense>
  );
}
