"use client";

import { useSyncExternalStore } from "react";
import Link from "next/link";

const emptySubscribe = () => () => {};

export function LandingNav() {
  const loggedIn = useSyncExternalStore(
    emptySubscribe,
    () => Boolean(localStorage.getItem("motivecho_token")),
    () => false
  );

  if (loggedIn) {
    return (
      <Link
        href="/dashboard"
        className="text-sm bg-orange-600 hover:bg-orange-700 text-white px-4 py-2 rounded-lg font-medium shadow-xs transition-colors"
      >
        Open Dashboard
      </Link>
    );
  }

  return (
    <div className="flex items-center gap-2 sm:gap-3">
      <Link
        href="/login"
        className="text-sm font-medium text-stone-600 hover:text-stone-900 px-3 py-1.5 rounded-lg hover:bg-stone-100 transition-colors"
      >
        Sign in
      </Link>
      <Link
        href="/signup"
        className="text-sm bg-orange-600 hover:bg-orange-700 text-white px-4 py-2 rounded-lg font-medium shadow-xs transition-colors"
      >
        Get Started
      </Link>
    </div>
  );
}
