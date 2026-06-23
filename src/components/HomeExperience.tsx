"use client";

import { useCallback, useState } from "react";
import { PlanetGlobe } from "@/components/PlanetGlobe";
import { PixelEditor } from "@/components/PixelEditor";
import {
  DEV_USER,
  localOwnershipRepository,
  type OwnedPlotRecord,
  type PlotArtwork,
} from "@/lib/devOwnership";
import type { PlotOwnershipRecord } from "@/lib/plotOwnership";

export type ExperienceMode = "home" | "explore" | "purchase";

export function HomeExperience() {
  const [mode, setMode] = useState<ExperienceMode>("home");
  const [selectedPlot, setSelectedPlot] =
    useState<PlotOwnershipRecord | null>(null);
  const [selectedOwnership, setSelectedOwnership] =
    useState<OwnedPlotRecord | null>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [zoomToPlotRequest, setZoomToPlotRequest] = useState(0);
  const [resetViewRotationRequest, setResetViewRotationRequest] = useState(0);
  const enterExploreMode = useCallback(() => setMode("explore"), []);
  const enterPurchaseMode = useCallback(() => {
    setSelectedPlot(null);
    setSelectedOwnership(null);
    setMode("purchase");
  }, []);
  const returnHome = useCallback(() => {
    setSelectedPlot(null);
    setSelectedOwnership(null);
    setIsEditing(false);
    setMode("home");
  }, []);
  const returnExplore = useCallback(() => {
    setSelectedPlot(null);
    setSelectedOwnership(null);
    setIsEditing(false);
    setMode("explore");
  }, []);
  const selectPlot = useCallback((plot: PlotOwnershipRecord | null) => {
    if (!plot) {
      setSelectedPlot(null);
      setSelectedOwnership(null);
      return;
    }

    const ownership = localOwnershipRepository.getPlot(plot.plot_id);
    setSelectedOwnership(ownership);
    setSelectedPlot(
      ownership
        ? {
            ...plot,
            availability_status: "owned",
          }
        : plot,
    );
  }, []);
  const zoomToPlot = useCallback(() => {
    setZoomToPlotRequest((request) => request + 1);
  }, []);
  const resetViewRotation = useCallback(() => {
    setResetViewRotationRequest((request) => request + 1);
  }, []);
  const buyPlot = useCallback(() => {
    if (!selectedPlot) {
      return;
    }

    const ownership = localOwnershipRepository.purchasePlot(
      selectedPlot,
      DEV_USER,
    );
    setSelectedOwnership(ownership);
    setSelectedPlot(ownership.plot);
  }, [selectedPlot]);
  const saveArtwork = useCallback(
    (artwork: PlotArtwork) => {
      if (!selectedPlot) {
        return;
      }

      const ownership = localOwnershipRepository.saveArtwork(
        selectedPlot.plot_id,
        DEV_USER.user_id,
        artwork,
      );
      setSelectedOwnership(ownership);
      setIsEditing(false);
    },
    [selectedPlot],
  );
  const isImmersive = mode !== "home";
  const isOwnedByCurrentUser =
    selectedOwnership?.owner.user_id === DEV_USER.user_id;
  const canBuy =
    selectedPlot?.availability_status === "available" &&
    selectedPlot.plot_zone === "land" &&
    !selectedOwnership;
  const selectedPlotLabel =
    selectedOwnership
      ? "Owned"
      : selectedPlot?.plot_zone === "no_plot_zone"
      ? "No Plot Zone"
      : selectedPlot?.plot_zone === "ocean"
        ? "Ocean"
        : selectedPlot?.availability_status === "available"
          ? "Available"
          : "Unavailable";
  const selectedPlotStatusClass =
    selectedOwnership
      ? "text-cyan-300"
      : selectedPlot?.plot_zone === "no_plot_zone"
      ? "text-amber-300"
      : selectedPlot?.plot_zone === "ocean"
        ? "text-slate-300"
        : selectedPlot?.availability_status === "available"
          ? "text-emerald-300"
          : "text-rose-300";

  return (
    <main className="relative flex min-h-screen flex-1 overflow-hidden bg-slate-950 text-white">
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_18%,rgba(34,211,238,0.2),transparent_34%),linear-gradient(180deg,rgba(15,23,42,0)_0%,#020617_82%)]" />
      <div className="absolute inset-0 bg-[linear-gradient(rgba(148,163,184,0.08)_1px,transparent_1px),linear-gradient(90deg,rgba(148,163,184,0.08)_1px,transparent_1px)] bg-[size:72px_72px] opacity-30" />

      <div className="absolute inset-0 z-0">
        <PlanetGlobe
          mode={mode}
          onEnterExploreMode={enterExploreMode}
          onSelectPlot={selectPlot}
          resetViewRotationRequest={resetViewRotationRequest}
          selectedArtwork={selectedOwnership?.artwork ?? null}
          selectedPlot={selectedPlot}
          zoomToPlotRequest={zoomToPlotRequest}
        />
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

      {isImmersive ? (
        <button
          type="button"
          onClick={resetViewRotation}
          className="fixed right-6 top-6 z-20 h-10 rounded-md border border-white/15 bg-slate-950/65 px-4 text-xs font-medium text-cyan-50/80 backdrop-blur transition hover:bg-slate-900/80 hover:text-white focus:outline-none focus:ring-4 focus:ring-cyan-200/15"
          title="Reset visual rotation"
        >
          Reset rotation
        </button>
      ) : null}

      {mode === "purchase" && selectedPlot ? (
        <aside className="fixed bottom-6 right-6 z-20 w-[min(20rem,calc(100vw-3rem))] rounded-lg border border-white/15 bg-slate-950/88 p-5 text-left shadow-2xl backdrop-blur-xl">
          <div className="flex items-center justify-between gap-4">
            <p className="text-xs font-medium uppercase text-cyan-100/55">
              Selected plot
            </p>
            <span
              className={`text-xs font-semibold uppercase ${selectedPlotStatusClass}`}
            >
              {selectedPlotLabel}
            </span>
          </div>
          <p className="mt-2 text-xl font-semibold text-white">
            #{selectedPlot.plot_id.toLocaleString()}
          </p>
          <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
            <div>
              <dt className="text-cyan-100/50">Land coverage</dt>
              <dd className="mt-1 font-medium text-cyan-50">
                {selectedPlot.land_coverage_percent.toFixed(0)}%
              </dd>
            </div>
            <div>
              <dt className="text-cyan-100/50">Estimated price</dt>
              <dd className="mt-1 font-medium text-cyan-50">
                $
                {(selectedOwnership?.purchase_price ??
                  selectedPlot.final_price
                ).toFixed(2)}
              </dd>
            </div>
          </dl>
          {selectedOwnership ? (
            <p className="mt-4 border-t border-white/10 pt-4 text-sm text-cyan-50/65">
              Owned by{" "}
              <span className="font-semibold text-cyan-100">
                {selectedOwnership.owner.username}
              </span>
            </p>
          ) : null}
          {canBuy ? (
            <button
              type="button"
              onClick={buyPlot}
              className="mt-5 h-10 w-full rounded-md bg-emerald-300 text-sm font-semibold text-slate-950 hover:bg-emerald-200"
            >
              Buy Plot
            </button>
          ) : null}
          {isOwnedByCurrentUser ? (
            <button
              type="button"
              onClick={() => setIsEditing(true)}
              className="mt-3 h-10 w-full rounded-md bg-cyan-300 text-sm font-semibold text-slate-950 hover:bg-cyan-200"
            >
              Edit Plot
            </button>
          ) : null}
          <button
            type="button"
            onClick={zoomToPlot}
            className="mt-5 h-10 w-full rounded-md border border-cyan-200/25 bg-cyan-300 text-sm font-semibold text-slate-950 transition hover:bg-cyan-200 focus:outline-none focus:ring-4 focus:ring-cyan-200/20"
          >
            Zoom to Plot
          </button>
        </aside>
      ) : null}

      {isEditing && selectedPlot && isOwnedByCurrentUser ? (
        <PixelEditor
          initialArtwork={selectedOwnership?.artwork ?? null}
          plotId={selectedPlot.plot_id}
          onCancel={() => setIsEditing(false)}
          onSave={saveArtwork}
        />
      ) : null}
    </main>
  );
}
