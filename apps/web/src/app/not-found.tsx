import Link from "next/link";
import { ArrowLeft, Mic } from "lucide-react";

export default function NotFound() {
  return (
    <div className="min-h-screen bg-stone-50 text-stone-900 flex items-center justify-center p-6">
      <div className="w-full max-w-md border border-stone-200 bg-white rounded-2xl p-8 text-center space-y-4 shadow-sm">
        <div className="h-10 w-10 rounded-xl bg-orange-600 text-white flex items-center justify-center mx-auto shadow-xs">
          <Mic className="h-5 w-5" />
        </div>
        <h1 className="text-2xl font-bold tracking-tight text-stone-900">Page not found</h1>
        <p className="text-sm text-stone-500">
          The page you are looking for does not exist or has been moved.
        </p>
        <Link
          href="/dashboard"
          className="inline-flex items-center gap-1.5 bg-orange-600 hover:bg-orange-700 text-white font-medium text-sm px-4 py-2 rounded-lg shadow-xs transition-colors"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Dashboard
        </Link>
      </div>
    </div>
  );
}
