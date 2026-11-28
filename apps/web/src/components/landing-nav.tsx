"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

export function LandingNav() {
  const [loggedIn, setLoggedIn] = useState(false);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoggedIn(Boolean(localStorage.getItem("nudge_token")));
  }, []);

  if (loggedIn) {
    return (
      <Link
        href="/dashboard"
        className="text-sm bg-indigo-600 hover:bg-indigo-500 text-white px-4 py-2 rounded-md font-medium"
      >
        Open Dashboard
      </Link>
    );
  }

  return (
    <div className="flex items-center gap-3">
      <Link href="/login" className="text-sm text-zinc-300 hover:text-white px-3 py-1.5">
        Sign in
      </Link>
      <Link
        href="/signup"
        className="text-sm bg-indigo-600 hover:bg-indigo-500 text-white px-4 py-2 rounded-md font-medium"
      >
        Get Started
      </Link>
    </div>
  );
}
