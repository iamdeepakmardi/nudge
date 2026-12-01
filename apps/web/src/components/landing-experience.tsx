"use client";

import "lenis/dist/lenis.css";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ReactLenis, useLenis } from "lenis/react";
import { ArrowDown, ArrowRight, ArrowUp, CheckCircle2, Mic, Search, Sparkles, Zap } from "lucide-react";
import { LandingNav } from "@/components/landing-nav";

const FEATURES = [
  {
    step: "01",
    icon: Zap,
    title: "Live Transcription",
    description: "Sub-500ms WebSocket streaming with accurate speaker diarization.",
  },
  {
    step: "02",
    icon: Sparkles,
    title: "AI Summaries & Actions",
    description: "Structured decisions, owners, and deadlines extracted automatically.",
  },
  {
    step: "03",
    icon: Search,
    title: "Instant Search",
    description: "Full-text search across every past meeting, decision, and transcript.",
  },
];

function ScrollProgressBar() {
  const barRef = useRef<HTMLDivElement>(null);

  useLenis((lenis) => {
    if (barRef.current) {
      barRef.current.style.transform = `scaleX(${lenis.progress})`;
    }
  });

  return (
    <div
      aria-hidden="true"
      className="fixed top-0 left-0 right-0 z-50 h-0.5 bg-zinc-900/60 pointer-events-none"
    >
      <div
        ref={barRef}
        className="h-full w-full origin-left bg-linear-to-r from-indigo-500 via-indigo-400 to-violet-400 will-change-transform"
        style={{ transform: "scaleX(0)" }}
      />
    </div>
  );
}

function Reveal({
  children,
  className = "",
  delayMs = 0,
}: {
  children: React.ReactNode;
  className?: string;
  delayMs?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { threshold: 0.15, rootMargin: "0px 0px -32px 0px" }
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      style={{ transitionDelay: `${delayMs}ms` }}
      className={`transition-all duration-700 ease-out motion-reduce:transition-none motion-reduce:opacity-100 motion-reduce:translate-y-0 ${
        visible ? "opacity-100 translate-y-0" : "opacity-0 translate-y-4"
      } ${className}`}
    >
      {children}
    </div>
  );
}

function LandingContent() {
  const lenis = useLenis();

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 flex flex-col relative selection:bg-indigo-500/30 selection:text-indigo-200">
      <ScrollProgressBar />

      {/* Subtle ambient glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-105 bg-[radial-gradient(ellipse_60%_50%_at_50%_0%,rgba(99,102,241,0.14),transparent)]"
      />

      <header className="sticky top-0 z-40 border-b border-zinc-800/80 bg-zinc-950/80 backdrop-blur-md">
        <div className="px-6 h-16 flex items-center justify-between max-w-5xl w-full mx-auto">
          <button
            type="button"
            onClick={() => lenis?.scrollTo(0)}
            className="flex items-center gap-2 font-semibold text-lg tracking-tight hover:opacity-90 transition-opacity cursor-pointer"
          >
            <Mic className="h-5 w-5 text-indigo-400" />
            <span>Nudge</span>
          </button>
          <LandingNav />
        </div>
      </header>

      <main className="flex-1 w-full max-w-5xl mx-auto px-6">
        {/* Hero */}
        <section className="pt-20 pb-20 sm:pt-28 sm:pb-24 text-center flex flex-col items-center">
          <span className="inline-flex items-center gap-2 rounded-full border border-indigo-500/25 bg-indigo-500/10 px-3.5 py-1 text-xs font-medium tracking-wide text-indigo-300 mb-6">
            <span className="h-1.5 w-1.5 rounded-full bg-indigo-400 animate-pulse" />
            AI Meeting Intelligence
          </span>

          <h1 className="text-4xl sm:text-6xl font-bold tracking-tight text-zinc-50 max-w-3xl mb-5 leading-[1.1]">
            Never take meeting notes again.
          </h1>

          <p className="text-zinc-400 text-base sm:text-lg max-w-xl mb-9 leading-relaxed">
            Nudge joins your Zoom and Google Meet calls, transcribes speech in real time, and
            distills decisions and action items automatically.
          </p>

          <div className="flex flex-wrap items-center justify-center gap-3 mb-16">
            <Link
              href="/signup"
              className="inline-flex items-center gap-2 bg-indigo-600 hover:bg-indigo-500 text-white px-6 py-3 rounded-lg text-sm font-medium transition-colors"
            >
              Get Started Free
              <ArrowRight className="h-4 w-4" />
            </Link>
            <button
              type="button"
              onClick={() => lenis?.scrollTo("#how-it-works", { offset: -72 })}
              className="inline-flex items-center gap-2 border border-zinc-800 hover:border-zinc-700 bg-zinc-900/60 hover:bg-zinc-900 text-zinc-300 hover:text-zinc-100 px-5 py-3 rounded-lg text-sm font-medium transition-colors cursor-pointer"
            >
              How it works
              <ArrowDown className="h-4 w-4 text-zinc-400" />
            </button>
          </div>

          {/* Compact product preview */}
          <div className="w-full max-w-3xl rounded-2xl border border-zinc-800/90 bg-zinc-900/50 p-5 sm:p-6 text-left shadow-2xl shadow-black/40">
            <div className="flex items-center justify-between border-b border-zinc-800/80 pb-3.5 mb-4">
              <div className="flex items-center gap-2 text-xs text-zinc-400 font-mono">
                <span className="h-2 w-2 rounded-full bg-emerald-400" />
                <span>Product Sync · Live</span>
              </div>
              <span className="text-[11px] font-mono text-indigo-300 bg-indigo-500/10 border border-indigo-500/20 px-2 py-0.5 rounded">
                320ms latency
              </span>
            </div>

            <div className="grid sm:grid-cols-5 gap-5">
              <div className="sm:col-span-3 space-y-3 text-sm">
                <div>
                  <span className="text-xs font-mono text-indigo-400">Maya</span>
                  <p className="text-zinc-300 mt-0.5">
                    Let&apos;s ship the WebSocket transcript search before Friday&apos;s release.
                  </p>
                </div>
                <div>
                  <span className="text-xs font-mono text-emerald-400">Liam</span>
                  <p className="text-zinc-400 mt-0.5">
                    Agreed — I&apos;ll finalize the index migration and share the PR today.
                  </p>
                </div>
              </div>

              <div className="sm:col-span-2 rounded-xl border border-zinc-800 bg-zinc-950/70 p-3.5 space-y-2.5">
                <div className="flex items-center gap-1.5 text-xs font-medium text-zinc-200">
                  <Sparkles className="h-3.5 w-3.5 text-indigo-400" />
                  <span>Extracted Action</span>
                </div>
                <div className="flex items-start gap-2 text-xs text-zinc-300">
                  <CheckCircle2 className="h-3.5 w-3.5 text-indigo-400 shrink-0 mt-0.5" />
                  <span>Finalize index migration &amp; open PR — Liam, today</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Three Core Pillars */}
        <section id="how-it-works" className="py-16 sm:py-24 border-t border-zinc-800/70">
          <Reveal className="text-center mb-12">
            <p className="text-xs uppercase tracking-widest text-indigo-400 font-medium mb-2">
              How it works
            </p>
            <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-zinc-100">
              From live audio to clear next steps.
            </h2>
          </Reveal>

          <div className="grid sm:grid-cols-3 gap-5">
            {FEATURES.map((feature, index) => {
              const Icon = feature.icon;
              return (
                <Reveal key={feature.step} delayMs={index * 90}>
                  <div className="h-full p-6 rounded-xl border border-zinc-800/90 bg-zinc-900/40 hover:border-zinc-700 hover:bg-zinc-900/70 transition-colors">
                    <div className="flex items-center justify-between mb-4">
                      <div className="h-9 w-9 rounded-lg bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center">
                        <Icon className="h-4 w-4 text-indigo-400" />
                      </div>
                      <span className="text-xs font-mono text-zinc-500">{feature.step}</span>
                    </div>
                    <h3 className="font-semibold text-zinc-100 mb-1.5">{feature.title}</h3>
                    <p className="text-sm text-zinc-400 leading-relaxed">{feature.description}</p>
                  </div>
                </Reveal>
              );
            })}
          </div>
        </section>

        {/* Closing CTA */}
        <section className="py-16 sm:py-20 border-t border-zinc-800/70">
          <Reveal>
            <div className="rounded-2xl border border-zinc-800 bg-linear-to-b from-zinc-900/80 to-zinc-900/30 px-6 py-12 text-center">
              <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-zinc-50 mb-3">
                Ready to skip the note-taking?
              </h2>
              <p className="text-sm sm:text-base text-zinc-400 max-w-md mx-auto mb-7">
                Connect your calendar in under a minute and let Nudge handle the rest.
              </p>
              <Link
                href="/signup"
                className="inline-flex items-center gap-2 bg-indigo-600 hover:bg-indigo-500 text-white px-6 py-3 rounded-lg text-sm font-medium transition-colors"
              >
                Create free account
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </Reveal>
        </section>
      </main>

      <footer className="border-t border-zinc-800/70">
        <div className="max-w-5xl mx-auto px-6 py-6 flex items-center justify-between text-xs text-zinc-500">
          <span>Nudge — Meeting Intelligence</span>
          <button
            type="button"
            onClick={() => lenis?.scrollTo(0)}
            className="inline-flex items-center gap-1.5 text-zinc-400 hover:text-zinc-200 transition-colors cursor-pointer"
          >
            Back to top
            <ArrowUp className="h-3.5 w-3.5" />
          </button>
        </div>
      </footer>
    </div>
  );
}

export function LandingExperience() {
  return (
    <ReactLenis
      root
      options={{
        lerp: 0.085,
        smoothWheel: true,
        anchors: true,
      }}
    >
      <LandingContent />
    </ReactLenis>
  );
}
