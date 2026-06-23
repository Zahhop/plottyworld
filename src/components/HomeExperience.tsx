"use client";

import { useCallback, useState } from "react";
import { PlanetGlobe } from "@/components/PlanetGlobe";

export type ExperienceMode = "home" | "explore" | "purchase";

export function HomeExperience() {
  const [mode, setMode] = useState<ExperienceMode>("home");
  const enterExploreMode = useCallback(() => setMode("explore"), []);
  const enterPurchaseMode = useCallback(() => setMode("purchase"), []);
  const returnHome = useCallback(() => setMode("home"), []);
  const returnExplore = useCallback(() => setMode("explore"), []);
  const isImmersive = mode !== "home";

  return (
    <main className="relative flex min-h-screen flex-1 overflow-hidden bg-slate-950 text-white">
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_18%,rgba(34,211,238,0.2),transparent_34%),linear-gradient(180deg,rgba(15,23,42,0)_0%,#020617_82%)]" />
      <div className="absolute inset-0 bg-[linear-gradient(rgba(148,163,184,0.08)_1px,transparent_1px),linear-gradient(90deg,rgba(148,163,184,0.08)_1px,transparent_1px)] bg-[size:72px_72px] opacity-30" />

      <div className="absolute inset-0 z-0">
        <PlanetGlobe mode={mode} onEnterExploreMode={enterExploreMode} />
      </div>

      <section className="pointer-events-none relative z-10 mx-auto flex min-h-screen w-full max-w-7xl flex-col items-center justify-between px-6 py-14 text-center sm:px-8 lg:px-10">
        <div
          className={`flex items-center gap-3 text-sm font-medium uppercase tracking-[0.35em] text-cyan-100/70 transition-all duration-700 ease-[cubic-bezier(.2,.8,.2,1)] ${
            isImmersive
              ? "-translate-y-4 opacity-35"
              : "translate-y-0 opacity-100"
          }`}
        >
          <span className="h-px w-10 bg-cyan-200/40" />
          PlottyWorld
          <span className="h-px w-10 bg-cyan-200/40" />
        </div>

        <div />

        <div
          className={`flex flex-col items-center transition-all duration-[900ms] ease-[cubic-bezier(.16,1,.3,1)] ${
            isImmersive
              ? "translate-y-14 opacity-20 blur-[0.75px]"
              : "translate-y-0 opacity-100 blur-0"
          }`}
        >
          <h1 className="max-w-4xl text-4xl font-semibold leading-tight text-white sm:text-6xl">
            Own a piece of the planet.
          </h1>
        </div>
      </section>

      {mode === "explore" ? (
        <button
          type="button"
          onClick={returnHome}
          className="fixed left-6 top-6 z-20 h-11 rounded-full border border-white/15 bg-white/10 px-5 text-sm font-medium text-cyan-50 backdrop-blur transition hover:bg-white/15 focus:outline-none focus:ring-4 focus:ring-cyan-200/15"
        >
          Back
        </button>
      ) : null}

      {mode === "explore" ? (
        <button
          type="button"
          onClick={enterPurchaseMode}
          className="fixed bottom-8 left-1/2 z-20 h-14 min-w-56 -translate-x-1/2 rounded-full border border-cyan-100/30 bg-cyan-300 px-8 text-base font-semibold text-slate-950 shadow-[0_0_52px_rgba(103,232,249,0.35)] transition hover:bg-cyan-200 focus:outline-none focus:ring-4 focus:ring-cyan-200/25"
        >
          Purchase Land
        </button>
      ) : null}

      {mode === "purchase" ? (
        <button
          type="button"
          onClick={returnExplore}
          className="fixed left-6 top-6 z-20 h-11 rounded-full border border-white/15 bg-white/10 px-5 text-sm font-medium text-cyan-50 backdrop-blur transition hover:bg-white/15 focus:outline-none focus:ring-4 focus:ring-cyan-200/15"
        >
          Back to Explore
        </button>
      ) : null}
    </main>
  );
}
