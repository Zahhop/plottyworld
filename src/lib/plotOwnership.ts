export type Coordinate = [longitude: number, latitude: number];

export type AvailabilityStatus =
  | "available"
  | "unavailable"
  | "reserved"
  | "owned";

export type PlotZone = "land" | "ocean" | "no_plot_zone";

export type PlotOwnershipRecord = {
  plot_id: number;
  sheet_x: number;
  sheet_y: number;
  land_coverage_percent: number;
  base_price: number;
  final_price: number;
  availability_status: AvailabilityStatus;
  plot_zone: PlotZone;
};

export type SampledPlot = PlotOwnershipRecord & {
  land_mask: boolean[];
};

export const PLOT_PIXEL_SIZE = 10;
export const SHEET_PIXEL_WIDTH = 45_000;
export const SHEET_PIXEL_HEIGHT = 22_500;
export const PLOT_COLUMNS = SHEET_PIXEL_WIDTH / PLOT_PIXEL_SIZE;
export const PLOT_ROWS = SHEET_PIXEL_HEIGHT / PLOT_PIXEL_SIZE;
export const GLOBAL_PLOT_COUNT = PLOT_COLUMNS * PLOT_ROWS;
export const PLOT_LONGITUDE_SPAN = 360 / PLOT_COLUMNS;
export const PLOT_LATITUDE_SPAN = 180 / PLOT_ROWS;
export const FULL_LAND_BASE_PRICE = 25;
export const MINIMUM_LAND_COVERAGE_PERCENT = 20;
export const MAX_PURCHASABLE_LATITUDE = 85;

type LandSampler = (coordinate: Coordinate) => boolean;

function wrapPlotX(sheetX: number) {
  return ((sheetX % PLOT_COLUMNS) + PLOT_COLUMNS) % PLOT_COLUMNS;
}

export function coordinateToPlotIndex([longitude, latitude]: Coordinate) {
  const normalizedLongitude = ((longitude + 180) % 360 + 360) % 360;
  const clampedLatitude = Math.min(90 - Number.EPSILON, Math.max(-90, latitude));

  return {
    sheetX: Math.min(
      PLOT_COLUMNS - 1,
      Math.floor(normalizedLongitude / PLOT_LONGITUDE_SPAN),
    ),
    sheetY: Math.min(
      PLOT_ROWS - 1,
      Math.floor((90 - clampedLatitude) / PLOT_LATITUDE_SPAN),
    ),
  };
}

export function getPlotBounds(sheetX: number, sheetY: number) {
  const normalizedX = wrapPlotX(sheetX);
  const normalizedY = Math.min(PLOT_ROWS - 1, Math.max(0, sheetY));
  const west = -180 + normalizedX * PLOT_LONGITUDE_SPAN;
  const north = 90 - normalizedY * PLOT_LATITUDE_SPAN;

  return {
    west,
    east: west + PLOT_LONGITUDE_SPAN,
    north,
    south: north - PLOT_LATITUDE_SPAN,
  };
}

export function samplePlot(
  sheetX: number,
  sheetY: number,
  isLand: LandSampler,
): SampledPlot {
  const normalizedX = wrapPlotX(sheetX);
  const normalizedY = Math.min(PLOT_ROWS - 1, Math.max(0, sheetY));
  const bounds = getPlotBounds(normalizedX, normalizedY);
  const isProjectionEdge =
    bounds.north > MAX_PURCHASABLE_LATITUDE ||
    bounds.south < -MAX_PURCHASABLE_LATITUDE;
  const landMask: boolean[] = [];
  let landSamples = 0;

  if (!isProjectionEdge) {
    for (let pixelY = 0; pixelY < PLOT_PIXEL_SIZE; pixelY++) {
      for (let pixelX = 0; pixelX < PLOT_PIXEL_SIZE; pixelX++) {
        const coordinate: Coordinate = [
          bounds.west +
            ((pixelX + 0.5) / PLOT_PIXEL_SIZE) * PLOT_LONGITUDE_SPAN,
          bounds.north -
            ((pixelY + 0.5) / PLOT_PIXEL_SIZE) * PLOT_LATITUDE_SPAN,
        ];
        const sampleIsLand = isLand(coordinate);

        landMask.push(sampleIsLand);
        landSamples += sampleIsLand ? 1 : 0;
      }
    }
  } else {
    landMask.push(
      ...Array.from({ length: PLOT_PIXEL_SIZE * PLOT_PIXEL_SIZE }, () => false),
    );
  }

  const landCoveragePercent =
    (landSamples / (PLOT_PIXEL_SIZE * PLOT_PIXEL_SIZE)) * 100;
  const finalPrice =
    Math.round(
      FULL_LAND_BASE_PRICE * (landCoveragePercent / 100) * 100,
    ) / 100;

  return {
    plot_id: normalizedY * PLOT_COLUMNS + normalizedX + 1,
    sheet_x: normalizedX,
    sheet_y: normalizedY,
    land_coverage_percent: landCoveragePercent,
    base_price: FULL_LAND_BASE_PRICE,
    final_price: finalPrice,
    availability_status:
      !isProjectionEdge &&
      landCoveragePercent >= MINIMUM_LAND_COVERAGE_PERCENT
        ? "available"
        : "unavailable",
    plot_zone: isProjectionEdge
      ? "no_plot_zone"
      : landCoveragePercent === 0
        ? "ocean"
        : "land",
    land_mask: landMask,
  };
}

export function getNearbyPlotIndices(
  center: Coordinate,
  halfWidth: number,
  halfHeight: number,
) {
  const centerIndex = coordinateToPlotIndex(center);
  const indices: Array<{ sheetX: number; sheetY: number }> = [];

  for (
    let sheetY = centerIndex.sheetY - halfHeight;
    sheetY <= centerIndex.sheetY + halfHeight;
    sheetY++
  ) {
    if (sheetY < 0 || sheetY >= PLOT_ROWS) {
      continue;
    }

    for (
      let sheetX = centerIndex.sheetX - halfWidth;
      sheetX <= centerIndex.sheetX + halfWidth;
      sheetX++
    ) {
      indices.push({
        sheetX: wrapPlotX(sheetX),
        sheetY,
      });
    }
  }

  return indices;
}
