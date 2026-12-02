"use client";

import { useEffect } from "react";
import Link from "next/link";
import { AlertTriangle, RotateCcw } from "lucide-react";

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("Unhandled route error:", error);
  }, [error]);

  return (
    <div className="min-h-screen bg-stone-50 text-stone-900 flex items-center justify-center p-6">
      <div className="w-full max-w-md border border-stone-200 bg-white rounded-2xl p-8 text-center space-y-4 shadow-sm animate-in fade-in duration-200">
        <div className="h-11 w-11 rounded-xl bg-red-50 border border-red-200 flex items-center justify-center mx-auto">
          <AlertTriangle className="h-5 w-5 text-red-600" />
        </div>
        <h1 className="text-lg font-semibold text-stone-900">Something went wrong</h1>
        <p className="text-sm text-stone-500">
          {error.message || "An unexpected error occurred while rendering this page."}
        </p>
        <div className="flex items-center justify-center gap-2 pt-2">
          <button
            type="button"
            onClick={reset}
            className="inline-flex items-center gap-1.5 bg-orange-600 hover:bg-orange-700 text-white font-medium text-sm px-4 py-2 rounded-lg shadow-xs transition-colors cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Try again
          </button>
          <Link
            href="/dashboard"
            className="inline-flex items-center justify-center bg-white hover:bg-stone-50 text-stone-700 border border-stone-200 font-medium text-sm px-4 py-2 rounded-lg transition-colors"
          >
            Dashboard
          </Link>
        </div>
      </div>
    </div>
  );
}
