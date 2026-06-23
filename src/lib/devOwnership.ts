import type { PlotOwnershipRecord } from "@/lib/plotOwnership";

export type DevUser = {
  user_id: string;
  username: string;
};

export type PlotArtwork = string[];

export type OwnedPlotRecord = {
  plot: PlotOwnershipRecord;
  owner: DevUser;
  purchase_price: number;
  purchased_at: string;
  artwork: PlotArtwork | null;
};

export interface OwnershipRepository {
  getPlot(plotId: number): OwnedPlotRecord | null;
  purchasePlot(plot: PlotOwnershipRecord, owner: DevUser): OwnedPlotRecord;
  saveArtwork(
    plotId: number,
    ownerId: string,
    artwork: PlotArtwork,
  ): OwnedPlotRecord;
}

export const DEV_USER: DevUser = {
  user_id: "dev-user-1",
  username: "Austin",
};

export const EMPTY_ARTWORK: PlotArtwork = Array.from(
  { length: 100 },
  () => "#e5e7eb",
);

const STORAGE_KEY = "plottyworld.dev.owned-plots.v1";

function readRecords() {
  if (typeof window === "undefined") {
    return {} as Record<string, OwnedPlotRecord>;
  }

  try {
    const parsed = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "{}");
    return parsed && typeof parsed === "object"
      ? (parsed as Record<string, OwnedPlotRecord>)
      : {};
  } catch {
    return {};
  }
}

function writeRecords(records: Record<string, OwnedPlotRecord>) {
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
}

export const localOwnershipRepository: OwnershipRepository = {
  getPlot(plotId) {
    return readRecords()[String(plotId)] ?? null;
  },

  purchasePlot(plot, owner) {
    if (
      plot.availability_status !== "available" ||
      plot.plot_zone !== "land"
    ) {
      throw new Error("Only available land plots can be purchased.");
    }

    const records = readRecords();
    const key = String(plot.plot_id);
    const existing = records[key];

    if (existing) {
      return existing;
    }

    const ownedPlot: OwnedPlotRecord = {
      plot: {
        ...plot,
        availability_status: "owned",
      },
      owner,
      purchase_price: plot.final_price,
      purchased_at: new Date().toISOString(),
      artwork: null,
    };
    records[key] = ownedPlot;
    writeRecords(records);
    return ownedPlot;
  },

  saveArtwork(plotId, ownerId, artwork) {
    if (artwork.length !== 100) {
      throw new Error("Plot artwork must contain exactly 100 pixels.");
    }

    const records = readRecords();
    const key = String(plotId);
    const ownedPlot = records[key];

    if (!ownedPlot || ownedPlot.owner.user_id !== ownerId) {
      throw new Error("Only the plot owner can save artwork.");
    }

    const updatedPlot = {
      ...ownedPlot,
      artwork: [...artwork],
    };
    records[key] = updatedPlot;
    writeRecords(records);
    return updatedPlot;
  },
};
