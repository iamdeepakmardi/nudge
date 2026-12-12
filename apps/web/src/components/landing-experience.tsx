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
      className="fixed top-0 left-0 right-0 z-50 h-0.5 bg-stone-200/70 pointer-events-none"
    >
      <div
        ref={barRef}
        className="h-full w-full origin-left bg-linear-to-r from-orange-600 via-orange-500 to-amber-400 will-change-transform"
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
    <div className="min-h-screen bg-white text-stone-900 flex flex-col relative selection:bg-orange-100 selection:text-orange-900">
      <ScrollProgressBar />

      {/* Subtle warm orange ambient glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-112 bg-[radial-gradient(ellipse_65%_55%_at_50%_0%,rgba(234,88,12,0.09),transparent)]"
      />

      <header className="sticky top-0 z-40 border-b border-stone-200/80 bg-white/85 backdrop-blur-md">
        <div className="px-6 h-16 flex items-center justify-between max-w-5xl w-full mx-auto">
          <button
            type="button"
            onClick={() => lenis?.scrollTo(0)}
            className="flex items-center gap-2.5 font-semibold text-lg tracking-tight text-stone-900 hover:opacity-90 transition-opacity cursor-pointer"
          >
            <span className="h-8 w-8 rounded-lg bg-orange-600 text-white flex items-center justify-center shadow-xs">
              <Mic className="h-4 w-4" />
            </span>
            <span>Motivecho</span>
          </button>
          <LandingNav />
        </div>
      </header>

      <main className="flex-1 w-full max-w-5xl mx-auto px-6">
        {/* Hero */}
        <section className="pt-18 pb-20 sm:pt-26 sm:pb-24 text-center flex flex-col items-center">
          <span className="inline-flex items-center gap-2 rounded-full border border-orange-200 bg-orange-50 px-3.5 py-1 text-xs font-medium tracking-wide text-orange-700 mb-6">
            <span className="h-1.5 w-1.5 rounded-full bg-orange-500 animate-pulse" />
            AI Meeting Intelligence
          </span>

          <h1 className="text-4xl sm:text-6xl font-bold tracking-tight text-stone-900 max-w-3xl mb-5 leading-[1.08]">
            Never take meeting notes again.
          </h1>

          <p className="text-stone-600 text-base sm:text-lg max-w-xl mb-9 leading-relaxed">
            Motivecho joins your Zoom and Google Meet calls, transcribes speech in real time, and
            distills decisions and action items automatically.
          </p>

          <div className="flex flex-wrap items-center justify-center gap-3 mb-16">
            <Link
              href="/signup"
              className="inline-flex items-center gap-2 bg-orange-600 hover:bg-orange-700 text-white px-6 py-3 rounded-xl text-sm font-medium shadow-sm shadow-orange-600/20 transition-colors"
            >
              Get Started Free
              <ArrowRight className="h-4 w-4" />
            </Link>
            <button
              type="button"
              onClick={() => lenis?.scrollTo("#how-it-works", { offset: -72 })}
              className="inline-flex items-center gap-2 border border-stone-200 hover:border-stone-300 bg-white hover:bg-stone-50 text-stone-700 hover:text-stone-900 px-5 py-3 rounded-xl text-sm font-medium shadow-2xs transition-colors cursor-pointer"
            >
              How it works
              <ArrowDown className="h-4 w-4 text-stone-400" />
            </button>
          </div>

          {/* Compact product preview */}
          <div className="w-full max-w-3xl rounded-2xl border border-stone-200 bg-white p-5 sm:p-6 text-left shadow-xl shadow-stone-900/5">
            <div className="flex items-center justify-between border-b border-stone-100 pb-3.5 mb-4">
              <div className="flex items-center gap-2 text-xs text-stone-500 font-mono">
                <span className="h-2 w-2 rounded-full bg-emerald-500" />
                <span>Product Sync · Live</span>
              </div>
              <span className="text-[11px] font-mono font-medium text-orange-700 bg-orange-50 border border-orange-200 px-2.5 py-0.5 rounded-full">
                320ms latency
              </span>
            </div>

            <div className="grid sm:grid-cols-5 gap-5">
              <div className="sm:col-span-3 space-y-3.5 text-sm">
                <div>
                  <span className="text-xs font-mono font-semibold text-orange-600">Maya</span>
                  <p className="text-stone-700 mt-0.5 leading-relaxed">
                    Let&apos;s ship the WebSocket transcript search before Friday&apos;s release.
                  </p>
                </div>
                <div>
                  <span className="text-xs font-mono font-semibold text-emerald-700">Liam</span>
                  <p className="text-stone-600 mt-0.5 leading-relaxed">
                    Agreed — I&apos;ll finalize the index migration and share the PR today.
                  </p>
                </div>
              </div>

              <div className="sm:col-span-2 rounded-xl border border-orange-200/80 bg-orange-50/50 p-3.5 space-y-2.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-stone-800">
                  <Sparkles className="h-3.5 w-3.5 text-orange-600" />
                  <span>Extracted Action</span>
                </div>
                <div className="flex items-start gap-2 text-xs text-stone-700 leading-relaxed">
                  <CheckCircle2 className="h-3.5 w-3.5 text-orange-600 shrink-0 mt-0.5" />
                  <span>Finalize index migration &amp; open PR — Liam, today</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Three Core Pillars */}
        <section id="how-it-works" className="py-16 sm:py-24 border-t border-stone-200/80">
          <Reveal className="text-center mb-12">
            <p className="text-xs uppercase tracking-widest text-orange-600 font-semibold mb-2">
              How it works
            </p>
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-stone-900">
              From live audio to clear next steps.
            </h2>
          </Reveal>

          <div className="grid sm:grid-cols-3 gap-5">
            {FEATURES.map((feature, index) => {
              const Icon = feature.icon;
              return (
                <Reveal key={feature.step} delayMs={index * 90}>
                  <div className="h-full p-6 rounded-2xl border border-stone-200 bg-white hover:border-orange-200 hover:shadow-md hover:shadow-orange-950/5 transition-all">
                    <div className="flex items-center justify-between mb-4">
                      <div className="h-10 w-10 rounded-xl bg-orange-50 border border-orange-200/80 flex items-center justify-center">
                        <Icon className="h-4 w-4 text-orange-600" />
                      </div>
                      <span className="text-xs font-mono font-medium text-stone-400">{feature.step}</span>
                    </div>
                    <h3 className="font-semibold text-stone-900 mb-1.5">{feature.title}</h3>
                    <p className="text-sm text-stone-600 leading-relaxed">{feature.description}</p>
                  </div>
                </Reveal>
              );
            })}
          </div>
        </section>

        {/* Closing CTA */}
        <section className="py-16 sm:py-20 border-t border-stone-200/80">
          <Reveal>
            <div className="rounded-2xl border border-orange-200/80 bg-linear-to-b from-orange-50/70 to-white px-6 py-12 text-center shadow-xs">
              <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-stone-900 mb-3">
                Ready to skip the note-taking?
              </h2>
              <p className="text-sm sm:text-base text-stone-600 max-w-md mx-auto mb-7">
                Connect your calendar in under a minute and let Motivecho handle the rest.
              </p>
              <Link
                href="/signup"
                className="inline-flex items-center gap-2 bg-orange-600 hover:bg-orange-700 text-white px-6 py-3 rounded-xl text-sm font-medium shadow-sm shadow-orange-600/20 transition-colors"
              >
                Create free account
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </Reveal>
        </section>
      </main>

      <footer className="border-t border-stone-200/80 bg-stone-50/60">
        <div className="max-w-5xl mx-auto px-6 py-6 flex items-center justify-between text-xs text-stone-500">
          <span>Motivecho — Meeting Intelligence</span>
          <button
            type="button"
            onClick={() => lenis?.scrollTo(0)}
            className="inline-flex items-center gap-1.5 text-stone-600 hover:text-orange-600 font-medium transition-colors cursor-pointer"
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
