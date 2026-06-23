"use client";

import { useState } from "react";
import {
  EMPTY_ARTWORK,
  type PlotArtwork,
} from "@/lib/devOwnership";

type PixelEditorProps = {
  initialArtwork: PlotArtwork | null;
  plotId: number;
  onCancel: () => void;
  onSave: (artwork: PlotArtwork) => void;
};

const COLORS = [
  "#0f172a",
  "#ffffff",
  "#22d3ee",
  "#2563eb",
  "#8b5cf6",
  "#ec4899",
  "#ef4444",
  "#f59e0b",
  "#facc15",
  "#22c55e",
];

export function PixelEditor({
  initialArtwork,
  plotId,
  onCancel,
  onSave,
}: PixelEditorProps) {
  const [pixels, setPixels] = useState<PlotArtwork>(
    initialArtwork ? [...initialArtwork] : [...EMPTY_ARTWORK],
  );
  const [activeColor, setActiveColor] = useState(COLORS[0]);

  const paintPixel = (index: number) => {
    setPixels((current) =>
      current.map((color, pixelIndex) =>
        pixelIndex === index ? activeColor : color,
      ),
    );
  };

  return (
    <div className="fixed inset-0 z-40 grid place-items-center bg-slate-950/75 p-4 backdrop-blur-sm">
      <section
        aria-label={`Edit plot ${plotId}`}
        className="w-full max-w-lg rounded-lg border border-white/15 bg-slate-950 p-5 shadow-2xl"
      >
        <div className="flex items-center justify-between gap-4">
          <div>
            <p className="text-xs font-medium uppercase text-cyan-100/55">
              Plot artwork
            </p>
            <h2 className="mt-1 text-xl font-semibold">#{plotId}</h2>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="h-9 px-3 text-sm text-cyan-50/65 hover:text-white"
          >
            Close
          </button>
        </div>

        <div className="mt-5 grid grid-cols-10 overflow-hidden rounded border border-white/20 bg-white/5">
          {pixels.map((color, index) => (
            <button
              key={index}
              type="button"
              aria-label={`Pixel ${index + 1}`}
              onClick={() => paintPixel(index)}
              className="aspect-square border-b border-r border-slate-950/30"
              style={{ backgroundColor: color }}
            />
          ))}
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-2">
          {COLORS.map((color) => (
            <button
              key={color}
              type="button"
              aria-label={`Use ${color}`}
              title={color}
              onClick={() => setActiveColor(color)}
              className={`h-8 w-8 rounded border ${
                activeColor === color
                  ? "border-white ring-2 ring-cyan-300"
                  : "border-white/20"
              }`}
              style={{ backgroundColor: color }}
            />
          ))}
        </div>

        <div className="mt-6 flex justify-end gap-3">
          <button
            type="button"
            onClick={() => setPixels([...EMPTY_ARTWORK])}
            className="h-10 rounded-md border border-white/15 px-4 text-sm text-cyan-50/75 hover:bg-white/10"
          >
            Clear
          </button>
          <button
            type="button"
            onClick={() => onSave(pixels)}
            className="h-10 rounded-md bg-cyan-300 px-5 text-sm font-semibold text-slate-950 hover:bg-cyan-200"
          >
            Save artwork
          </button>
        </div>
      </section>
    </div>
  );
}
