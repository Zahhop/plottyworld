"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";
import { feature, mesh } from "topojson-client";
import type {
  FeatureCollection,
  MultiLineString,
  MultiPolygon,
  Polygon,
} from "geojson";
import countriesAtlas from "world-atlas/countries-50m.json";
import landAtlas from "world-atlas/land-10m.json";
import type { ExperienceMode } from "@/components/HomeExperience";
import {
  coordinateToPlotIndex,
  getPlotBounds,
  PLOT_LATITUDE_SPAN,
  PLOT_LONGITUDE_SPAN,
  samplePlot,
  type Coordinate,
  type PlotOwnershipRecord,
} from "@/lib/plotOwnership";

type LandPolygon = {
  rings: Coordinate[][];
  bounds: {
    minLongitude: number;
    maxLongitude: number;
    minLatitude: number;
    maxLatitude: number;
  };
};

type PurchaseGuide = {
  bucket: string;
  hoverBucket: string;
  hoverMaterial: THREE.MeshBasicMaterial;
  hoverMesh: THREE.Mesh;
  lineMaterial: THREE.LineBasicMaterial;
  lines: THREE.LineSegments;
};

type LocalVectorSurface = {
  bucket: string;
  canvas: HTMLCanvasElement;
  context: CanvasRenderingContext2D;
  material: THREE.MeshBasicMaterial;
  mesh: THREE.Mesh;
  texture: THREE.CanvasTexture;
};

type VectorTileWindow = {
  bucketSize: number;
  halfLatitude: number;
  halfLongitude: number;
  key: string;
};

type PlanetGlobeProps = {
  mode: ExperienceMode;
  onEnterExploreMode: () => void;
  onSelectPlot: (plot: PlotOwnershipRecord | null) => void;
  resetViewRotationRequest: number;
  selectedArtwork: string[] | null;
  selectedPlot: PlotOwnershipRecord | null;
  zoomToPlotRequest: number;
};

const EARTH_RADIUS = 2;
const VECTOR_SURFACE_RADIUS = 2.0001;
const COASTLINE_RADIUS = 2.0002;
const COUNTRY_BORDER_RADIUS = 2.00035;
const GRID_RADIUS = 2.0005;
const HOVER_RADIUS = 2.00065;
const SELECTED_RADIUS = 2.0008;
const ARTWORK_RADIUS = 2.00095;
const IDLE_CAMERA_Z = 8.4;
const EXPLORE_CAMERA_Z = 3.45;
const PURCHASE_CAMERA_Z = 3.2;
const MIN_CAMERA_Z = 2.0014;
const PLOT_FOCUS_CAMERA_Z = 2.0048;
const MAX_CAMERA_Z = 8.4;
const MAX_VERTICAL_ROTATION = THREE.MathUtils.degToRad(89.5);
const TARGET_TEXTURE_WIDTH = 8192;
const VECTOR_TILE_WIDTH = 1536;
const VECTOR_TILE_HEIGHT = 1024;
const OCEAN_COLOR = "#74d5f4";
const LAND_COLOR = "#e5e7eb";

function unwrapRing(points: Coordinate[]) {
  const ring = points.slice(0, -1);
  const unwrapped: Coordinate[] = [];
  let offset = 0;
  let previousLongitude = ring[0]?.[0] ?? 0;

  for (const [longitude, latitude] of ring) {
    let nextLongitude = longitude + offset;
    const delta = nextLongitude - previousLongitude;

    if (delta > 180) {
      offset -= 360;
      nextLongitude = longitude + offset;
    } else if (delta < -180) {
      offset += 360;
      nextLongitude = longitude + offset;
    }

    unwrapped.push([nextLongitude, latitude]);
    previousLongitude = nextLongitude;
  }

  return unwrapped;
}

function getBounds(rings: Coordinate[][]): LandPolygon["bounds"] {
  return rings[0].reduce(
    (bounds, [longitude, latitude]) => ({
      minLongitude: Math.min(bounds.minLongitude, longitude),
      maxLongitude: Math.max(bounds.maxLongitude, longitude),
      minLatitude: Math.min(bounds.minLatitude, latitude),
      maxLatitude: Math.max(bounds.maxLatitude, latitude),
    }),
    {
      minLongitude: Infinity,
      maxLongitude: -Infinity,
      minLatitude: Infinity,
      maxLatitude: -Infinity,
    },
  );
}

function getLandPolygons() {
  type Atlas = typeof landAtlas & { objects: { land: unknown } };
  const atlas = landAtlas as Atlas;
  const collection = feature(
    atlas as never,
    atlas.objects.land as never,
  ) as unknown as FeatureCollection<Polygon | MultiPolygon>;

  return collection.features.flatMap((item) => {
    const geometry = item.geometry;
    const polygons =
      geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;

    return polygons
      .map((polygon) => polygon.map((ring) => unwrapRing(ring as Coordinate[])))
      .filter((rings) => rings[0].length >= 3)
      .map((rings) => ({
        rings,
        bounds: getBounds(rings),
      }));
  });
}

const LAND_POLYGONS = getLandPolygons();
const LAND_LATITUDE_BANDS = Array.from(
  { length: 18 },
  () => [] as LandPolygon[],
);

for (const polygon of LAND_POLYGONS) {
  const minBand = Math.min(
    LAND_LATITUDE_BANDS.length - 1,
    Math.max(0, Math.floor((polygon.bounds.minLatitude + 90) / 10)),
  );
  const maxBand = Math.min(
    LAND_LATITUDE_BANDS.length - 1,
    Math.floor((polygon.bounds.maxLatitude + 90) / 10),
  );

  for (let band = minBand; band <= maxBand; band++) {
    LAND_LATITUDE_BANDS[band].push(polygon);
  }
}

function toSpherePoint([longitude, latitude]: Coordinate, radius: number) {
  const phi = THREE.MathUtils.degToRad(90 - latitude);
  const theta = THREE.MathUtils.degToRad(longitude + 180);

  return new THREE.Vector3(
    -radius * Math.sin(phi) * Math.cos(theta),
    radius * Math.cos(phi),
    radius * Math.sin(phi) * Math.sin(theta),
  );
}

function pointInRing(point: Coordinate, ring: Coordinate[]) {
  const [x, y] = point;
  let inside = false;

  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    const intersects =
      yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;

    if (intersects) {
      inside = !inside;
    }
  }

  return inside;
}

function pointInLandPolygon(point: Coordinate, polygon: LandPolygon) {
  if (!pointInRing(point, polygon.rings[0])) {
    return false;
  }

  return !polygon.rings.slice(1).some((hole) => pointInRing(point, hole));
}

function createEarthTexture(maxAnisotropy: number, maxTextureSize: number) {
  const canvas = document.createElement("canvas");
  const textureWidth = Math.min(TARGET_TEXTURE_WIDTH, maxTextureSize);
  const textureHeight = textureWidth / 2;

  canvas.width = textureWidth;
  canvas.height = textureHeight;

  const context = canvas.getContext("2d");

  if (!context) {
    throw new Error("Unable to create Earth texture canvas.");
  }

  context.fillStyle = OCEAN_COLOR;
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = LAND_COLOR;

  const project = ([longitude, latitude]: Coordinate): Coordinate => [
    ((longitude + 180) / 360) * canvas.width,
    ((90 - latitude) / 180) * canvas.height,
  ];

  for (const polygon of LAND_POLYGONS) {
    for (const shift of [-360, 0, 360]) {
      context.beginPath();

      for (const ring of polygon.rings) {
        ring.forEach((point, index) => {
          const [x, y] = project([point[0] + shift, point[1]]);

          if (index === 0) {
            context.moveTo(x, y);
          } else {
            context.lineTo(x, y);
          }
        });
        context.closePath();
      }

      context.fill("evenodd");
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = Math.max(8, maxAnisotropy);

  return texture;
}

function createCoastlineGeometry() {
  const vertices: number[] = [];
  const maxSegmentDegrees = 0.18;

  for (const polygon of LAND_POLYGONS) {
    for (const ring of polygon.rings) {
      for (let index = 0; index < ring.length; index++) {
        const from = ring[index];
        const to = ring[(index + 1) % ring.length];
        const distance = Math.max(
          Math.abs(to[0] - from[0]),
          Math.abs(to[1] - from[1]),
        );
        const steps = Math.max(1, Math.ceil(distance / maxSegmentDegrees));

        for (let step = 0; step < steps; step++) {
          const startRatio = step / steps;
          const endRatio = (step + 1) / steps;
          const start: Coordinate = [
            THREE.MathUtils.lerp(from[0], to[0], startRatio),
            THREE.MathUtils.lerp(from[1], to[1], startRatio),
          ];
          const end: Coordinate = [
            THREE.MathUtils.lerp(from[0], to[0], endRatio),
            THREE.MathUtils.lerp(from[1], to[1], endRatio),
          ];
          const startPoint = toSpherePoint(start, COASTLINE_RADIUS);
          const endPoint = toSpherePoint(end, COASTLINE_RADIUS);

          vertices.push(
            startPoint.x,
            startPoint.y,
            startPoint.z,
            endPoint.x,
            endPoint.y,
            endPoint.z,
          );
        }
      }
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(vertices, 3),
  );

  return geometry;
}

function createCountryBorderGeometry() {
  type Atlas = typeof countriesAtlas & {
    objects: { countries: unknown };
  };
  const atlas = countriesAtlas as Atlas;
  const borders = mesh(
    atlas as never,
    atlas.objects.countries as never,
    (left, right) => left !== right,
  ) as unknown as MultiLineString;
  const vertices: number[] = [];
  const maxSegmentDegrees = 0.24;

  for (const rawLine of borders.coordinates) {
    const line = unwrapRing(
      [
        ...rawLine.map(([longitude, latitude]) => [
          longitude,
          latitude,
        ]),
        rawLine[0],
      ] as Coordinate[],
    );

    for (let index = 0; index < line.length - 1; index++) {
      const from = line[index];
      const to = line[index + 1];
      const distance = Math.max(
        Math.abs(to[0] - from[0]),
        Math.abs(to[1] - from[1]),
      );
      const steps = Math.max(1, Math.ceil(distance / maxSegmentDegrees));

      for (let step = 0; step < steps; step++) {
        const startRatio = step / steps;
        const endRatio = (step + 1) / steps;
        const startPoint = toSpherePoint(
          [
            THREE.MathUtils.lerp(from[0], to[0], startRatio),
            THREE.MathUtils.lerp(from[1], to[1], startRatio),
          ],
          COUNTRY_BORDER_RADIUS,
        );
        const endPoint = toSpherePoint(
          [
            THREE.MathUtils.lerp(from[0], to[0], endRatio),
            THREE.MathUtils.lerp(from[1], to[1], endRatio),
          ],
          COUNTRY_BORDER_RADIUS,
        );

        vertices.push(
          startPoint.x,
          startPoint.y,
          startPoint.z,
          endPoint.x,
          endPoint.y,
          endPoint.z,
        );
      }
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(vertices, 3),
  );

  return geometry;
}

function normalizeLongitude(longitude: number) {
  return ((((longitude + 180) % 360) + 360) % 360) - 180;
}

function normalizeAngle(angle: number) {
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

function vectorToCoordinate(point: THREE.Vector3): Coordinate {
  const normalized = point.clone().normalize();
  const latitude = THREE.MathUtils.radToDeg(Math.asin(normalized.y));
  const theta = Math.atan2(normalized.z, -normalized.x);

  return [normalizeLongitude(THREE.MathUtils.radToDeg(theta) - 180), latitude];
}

function pointInAnyLandPolygon(point: Coordinate) {
  const band = THREE.MathUtils.clamp(
    Math.floor((point[1] + 90) / 10),
    0,
    LAND_LATITUDE_BANDS.length - 1,
  );

  return LAND_LATITUDE_BANDS[band].some((polygon) => {
    const longitude =
      point[0] < polygon.bounds.minLongitude
        ? point[0] + 360
        : point[0] > polygon.bounds.maxLongitude
          ? point[0] - 360
          : point[0];

    if (
      longitude < polygon.bounds.minLongitude ||
      longitude > polygon.bounds.maxLongitude ||
      point[1] < polygon.bounds.minLatitude ||
      point[1] > polygon.bounds.maxLatitude
    ) {
      return false;
    }

    return pointInLandPolygon([longitude, point[1]], polygon);
  });
}

function getPurchaseGridOpacity(cameraZ: number) {
  return 1 - THREE.MathUtils.smoothstep(cameraZ, MIN_CAMERA_Z, 2.052);
}

function getVectorSurfaceOpacity(cameraZ: number) {
  return 1 - THREE.MathUtils.smoothstep(cameraZ, 2.055, 2.24);
}

function getVectorTileWindow(cameraZ: number): VectorTileWindow {
  if (cameraZ > 2.14) {
    return {
      bucketSize: 1,
      halfLongitude: 5,
      halfLatitude: 3.5,
      key: "regional",
    };
  }

  if (cameraZ > 2.06) {
    return {
      bucketSize: 0.4,
      halfLongitude: 2,
      halfLatitude: 1.4,
      key: "local",
    };
  }

  if (cameraZ > 2.015) {
    return {
      bucketSize: 0.12,
      halfLongitude: 0.7,
      halfLatitude: 0.5,
      key: "street",
    };
  }

  return {
    bucketSize: 0.02,
    halfLongitude: 0.12,
    halfLatitude: 0.085,
    key: "plot",
  };
}

function getDragSensitivity(cameraZ: number) {
  if (cameraZ > 4.2) {
    return {
      longitude: 0.006,
      latitude: 0.004,
      inertiaLongitude: 0.0008,
      inertiaLatitude: 0.0005,
    };
  }

  if (cameraZ > 2.45) {
    return {
      longitude: 0.0022,
      latitude: 0.0015,
      inertiaLongitude: 0.00028,
      inertiaLatitude: 0.00018,
    };
  }

  if (cameraZ > 2.12) {
    return {
      longitude: 0.00042,
      latitude: 0.0003,
      inertiaLongitude: 0.000045,
      inertiaLatitude: 0.00003,
    };
  }

  if (cameraZ > 2.02) {
    return {
      longitude: 0.000075,
      latitude: 0.000055,
      inertiaLongitude: 0.000006,
      inertiaLatitude: 0.000004,
    };
  }

  return {
    longitude: 0.000015,
    latitude: 0.000011,
    inertiaLongitude: 0,
    inertiaLatitude: 0,
  };
}

function getWheelSensitivity(cameraZ: number) {
  if (cameraZ > 4.2) {
    return 0.0025;
  }

  if (cameraZ > 2.45) {
    return 0.0008;
  }

  if (cameraZ > 2.12) {
    return 0.00014;
  }

  if (cameraZ > 2.02) {
    return 0.00003;
  }

  return 0.000006;
}

function createPurchaseGuideGeometry(center: Coordinate) {
  const lineVertices: number[] = [];
  const centerPlot = coordinateToPlotIndex(center);
  const halfWidth = 10;
  const halfHeight = 8;
  const centerBounds = getPlotBounds(
    centerPlot.sheetX,
    centerPlot.sheetY,
  );
  const west = centerBounds.west - halfWidth * PLOT_LONGITUDE_SPAN;
  const east = centerBounds.east + halfWidth * PLOT_LONGITUDE_SPAN;
  const north = Math.min(
    90,
    centerBounds.north + halfHeight * PLOT_LATITUDE_SPAN,
  );
  const south = Math.max(
    -90,
    centerBounds.south - halfHeight * PLOT_LATITUDE_SPAN,
  );

  const pushLine = (from: Coordinate, to: Coordinate, segments: number) => {
    for (let segment = 0; segment < segments; segment++) {
      const startRatio = segment / segments;
      const endRatio = (segment + 1) / segments;
      const start = toSpherePoint(
        [
          THREE.MathUtils.lerp(from[0], to[0], startRatio),
          THREE.MathUtils.lerp(from[1], to[1], startRatio),
        ],
        GRID_RADIUS,
      );
      const end = toSpherePoint(
        [
          THREE.MathUtils.lerp(from[0], to[0], endRatio),
          THREE.MathUtils.lerp(from[1], to[1], endRatio),
        ],
        GRID_RADIUS,
      );

      lineVertices.push(start.x, start.y, start.z, end.x, end.y, end.z);
    }
  };

  for (let offset = -halfWidth; offset <= halfWidth + 1; offset++) {
    const longitude =
      centerBounds.west + offset * PLOT_LONGITUDE_SPAN;
    pushLine([longitude, north], [longitude, south], 4);
  }

  for (let offset = -halfHeight; offset <= halfHeight + 1; offset++) {
    const latitude = centerBounds.north - offset * PLOT_LATITUDE_SPAN;
    pushLine([west, latitude], [east, latitude], 6);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(lineVertices, 3),
  );

  return geometry;
}

function createPlotCellGeometry(sheetX: number, sheetY: number) {
  return createPlotSurfaceGeometry(sheetX, sheetY, HOVER_RADIUS);
}

function createPlotSurfaceGeometry(
  sheetX: number,
  sheetY: number,
  radius: number,
) {
  const bounds = getPlotBounds(sheetX, sheetY);
  const corners = [
    toSpherePoint([bounds.west, bounds.north], radius),
    toSpherePoint([bounds.west, bounds.south], radius),
    toSpherePoint([bounds.east, bounds.north], radius),
    toSpherePoint([bounds.east, bounds.south], radius),
  ];
  const vertices = [
    ...corners[0].toArray(),
    ...corners[1].toArray(),
    ...corners[2].toArray(),
    ...corners[2].toArray(),
    ...corners[1].toArray(),
    ...corners[3].toArray(),
  ];
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(vertices, 3),
  );
  geometry.setAttribute(
    "uv",
    new THREE.Float32BufferAttribute(
      [
        0, 1,
        0, 0,
        1, 1,
        1, 1,
        0, 0,
        1, 0,
      ],
      2,
    ),
  );

  return geometry;
}

function createArtworkTexture(artwork: string[]) {
  const canvas = document.createElement("canvas");
  canvas.width = 10;
  canvas.height = 10;
  const context = canvas.getContext("2d");

  if (!context) {
    throw new Error("Unable to create plot artwork texture.");
  }

  artwork.forEach((color, index) => {
    context.fillStyle = color;
    context.fillRect(index % 10, Math.floor(index / 10), 1, 1);
  });

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.generateMipmaps = false;
  texture.minFilter = THREE.NearestFilter;
  texture.magFilter = THREE.NearestFilter;
  texture.needsUpdate = true;

  return texture;
}

function getPlotCenter(plot: PlotOwnershipRecord): Coordinate {
  const bounds = getPlotBounds(plot.sheet_x, plot.sheet_y);

  return [
    normalizeLongitude((bounds.west + bounds.east) / 2),
    (bounds.north + bounds.south) / 2,
  ];
}

function getQuaternionForCoordinate(coordinate: Coordinate) {
  return new THREE.Quaternion().setFromUnitVectors(
    toSpherePoint(coordinate, 1).normalize(),
    new THREE.Vector3(0, 0, 1),
  );
}

function createVectorSurfaceGeometry(
  center: Coordinate,
  tileWindow: VectorTileWindow,
) {
  const columns = 32;
  const rows = 24;
  const vertices: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const west = center[0] - tileWindow.halfLongitude;
  const east = center[0] + tileWindow.halfLongitude;
  const north = Math.min(89.9, center[1] + tileWindow.halfLatitude);
  const south = Math.max(-89.9, center[1] - tileWindow.halfLatitude);

  for (let row = 0; row <= rows; row++) {
    const v = row / rows;
    const latitude = THREE.MathUtils.lerp(north, south, v);

    for (let column = 0; column <= columns; column++) {
      const u = column / columns;
      const longitude = THREE.MathUtils.lerp(west, east, u);
      const point = toSpherePoint([longitude, latitude], VECTOR_SURFACE_RADIUS);
      vertices.push(point.x, point.y, point.z);
      uvs.push(u, 1 - v);
    }
  }

  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const topLeft = row * (columns + 1) + column;
      const bottomLeft = (row + 1) * (columns + 1) + column;
      indices.push(
        topLeft,
        bottomLeft,
        topLeft + 1,
        topLeft + 1,
        bottomLeft,
        bottomLeft + 1,
      );
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(vertices, 3),
  );
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);

  return geometry;
}

function drawVectorSurface(
  context: CanvasRenderingContext2D,
  center: Coordinate,
  tileWindow: VectorTileWindow,
) {
  const canvas = context.canvas;
  const west = center[0] - tileWindow.halfLongitude;
  const east = center[0] + tileWindow.halfLongitude;
  const north = Math.min(89.9, center[1] + tileWindow.halfLatitude);
  const south = Math.max(-89.9, center[1] - tileWindow.halfLatitude);
  const project = ([longitude, latitude]: Coordinate): Coordinate => [
    ((longitude - west) / (east - west)) * canvas.width,
    ((north - latitude) / (north - south)) * canvas.height,
  ];

  context.fillStyle = OCEAN_COLOR;
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = LAND_COLOR;

  for (const polygon of LAND_POLYGONS) {
    if (
      polygon.bounds.maxLatitude < south ||
      polygon.bounds.minLatitude > north
    ) {
      continue;
    }

    for (const shift of [-360, 0, 360]) {
      const shiftedMin = polygon.bounds.minLongitude + shift;
      const shiftedMax = polygon.bounds.maxLongitude + shift;

      if (shiftedMax < west || shiftedMin > east) {
        continue;
      }

      context.beginPath();
      for (const ring of polygon.rings) {
        ring.forEach((point, index) => {
          const [x, y] = project([point[0] + shift, point[1]]);

          if (index === 0) {
            context.moveTo(x, y);
          } else {
            context.lineTo(x, y);
          }
        });
        context.closePath();
      }
      context.fill("evenodd");
    }
  }
}

function getPlanetCoordinateAtPointer(
  raycaster: THREE.Raycaster,
  pointer: THREE.Vector2,
  camera: THREE.Camera,
  earth: THREE.Mesh,
  planet: THREE.Group,
) {
  raycaster.setFromCamera(pointer, camera);
  const intersection = raycaster.intersectObject(earth)[0];

  if (!intersection) {
    return null;
  }

  return vectorToCoordinate(planet.worldToLocal(intersection.point.clone()));
}

function updateHoveredPlot(
  guide: PurchaseGuide,
  coordinate: Coordinate | null,
) {
  if (!coordinate) {
    guide.hoverMesh.visible = false;
    guide.hoverBucket = "";
    return null;
  }

  const plotIndex = coordinateToPlotIndex(coordinate);
  const nextBucket = `${plotIndex.sheetX}:${plotIndex.sheetY}`;

  if (nextBucket !== guide.hoverBucket) {
    guide.hoverMesh.geometry.dispose();
    guide.hoverMesh.geometry = createPlotCellGeometry(
      plotIndex.sheetX,
      plotIndex.sheetY,
    );
    guide.hoverBucket = nextBucket;
  }

  guide.hoverMesh.visible = true;
  return plotIndex;
}

function updateLocalVectorSurface(
  surface: LocalVectorSurface,
  center: Coordinate,
  cameraZ: number,
) {
  const tileWindow = getVectorTileWindow(cameraZ);
  const longitudeBucket =
    Math.round(center[0] / tileWindow.bucketSize) * tileWindow.bucketSize;
  const latitudeBucket =
    Math.round(center[1] / tileWindow.bucketSize) * tileWindow.bucketSize;
  const nextBucket = `${tileWindow.key}:${longitudeBucket}:${latitudeBucket}`;

  if (nextBucket === surface.bucket) {
    return;
  }

  const bucketCenter: Coordinate = [longitudeBucket, latitudeBucket];
  drawVectorSurface(surface.context, bucketCenter, tileWindow);
  surface.texture.needsUpdate = true;
  surface.mesh.geometry.dispose();
  surface.mesh.geometry = createVectorSurfaceGeometry(
    bucketCenter,
    tileWindow,
  );
  surface.bucket = nextBucket;
}

function getVisibleCenter(planet: THREE.Group) {
  const visibleDirection = new THREE.Vector3(0, 0, 1).applyQuaternion(
    planet.quaternion.clone().invert(),
  );

  return vectorToCoordinate(visibleDirection);
}

function easeInOutCubic(value: number) {
  return value < 0.5
    ? 4 * value * value * value
    : 1 - Math.pow(-2 * value + 2, 3) / 2;
}

export function PlanetGlobe({
  mode,
  onEnterExploreMode,
  onSelectPlot,
  resetViewRotationRequest,
  selectedArtwork,
  selectedPlot,
  zoomToPlotRequest,
}: PlanetGlobeProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const modeRef = useRef(mode);
  const selectedPlotRef = useRef(selectedPlot);
  const resetViewRotationRequestRef = useRef(resetViewRotationRequest);
  const selectedArtworkRef = useRef(selectedArtwork);
  const zoomToPlotRequestRef = useRef(zoomToPlotRequest);

  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);

  useEffect(() => {
    selectedPlotRef.current = selectedPlot;
  }, [selectedPlot]);

  useEffect(() => {
    selectedArtworkRef.current = selectedArtwork;
  }, [selectedArtwork]);

  useEffect(() => {
    resetViewRotationRequestRef.current = resetViewRotationRequest;
  }, [resetViewRotationRequest]);

  useEffect(() => {
    zoomToPlotRequestRef.current = zoomToPlotRequest;
  }, [zoomToPlotRequest]);

  useEffect(() => {
    if (!containerRef.current) {
      return;
    }

    const container = containerRef.current;
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(38, 1, 0.0001, 100);
    camera.position.set(0, 0, IDLE_CAMERA_Z);

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: "high-performance",
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setClearColor(0x000000, 0);
    container.appendChild(renderer.domElement);

    const planet = new THREE.Group();
    planet.rotation.set(
      THREE.MathUtils.degToRad(-10),
      THREE.MathUtils.degToRad(-34),
      0,
    );
    scene.add(planet);

    const earthTexture = createEarthTexture(
      renderer.capabilities.getMaxAnisotropy(),
      renderer.capabilities.maxTextureSize,
    );
    const earthMaterial = new THREE.MeshStandardMaterial({
      map: earthTexture,
      roughness: 0.72,
      metalness: 0.02,
    });
    const earth = new THREE.Mesh(
      new THREE.SphereGeometry(EARTH_RADIUS, 192, 192),
      earthMaterial,
    );
    planet.add(earth);

    const coastlineMaterial = new THREE.LineBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0,
      depthTest: true,
      depthWrite: false,
    });
    const coastlines = new THREE.LineSegments(
      createCoastlineGeometry(),
      coastlineMaterial,
    );
    coastlines.userData = {
      kind: "spherical-coastlines",
    };
    planet.add(coastlines);

    const countryBorderMaterial = new THREE.LineBasicMaterial({
      color: 0x111827,
      transparent: true,
      opacity: 0,
      depthTest: true,
      depthWrite: false,
    });
    const countryBorders = new THREE.LineSegments(
      createCountryBorderGeometry(),
      countryBorderMaterial,
    );
    countryBorders.userData = {
      kind: "country-borders",
    };
    planet.add(countryBorders);

    const vectorCanvas = document.createElement("canvas");
    vectorCanvas.width = VECTOR_TILE_WIDTH;
    vectorCanvas.height = VECTOR_TILE_HEIGHT;
    const vectorContext = vectorCanvas.getContext("2d");

    if (!vectorContext) {
      throw new Error("Unable to create local vector surface.");
    }

    const vectorTexture = new THREE.CanvasTexture(vectorCanvas);
    vectorTexture.colorSpace = THREE.SRGBColorSpace;
    vectorTexture.generateMipmaps = false;
    vectorTexture.minFilter = THREE.LinearFilter;
    vectorTexture.magFilter = THREE.LinearFilter;
    vectorTexture.anisotropy = renderer.capabilities.getMaxAnisotropy();
    const vectorMaterial = new THREE.MeshBasicMaterial({
      map: vectorTexture,
      transparent: true,
      opacity: 0,
      depthTest: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const vectorMesh = new THREE.Mesh(
      new THREE.BufferGeometry(),
      vectorMaterial,
    );
    vectorMesh.visible = false;
    vectorMesh.renderOrder = 1;
    vectorMesh.userData = {
      kind: "local-vector-earth-surface",
    };
    planet.add(vectorMesh);
    const localVectorSurface: LocalVectorSurface = {
      bucket: "",
      canvas: vectorCanvas,
      context: vectorContext,
      material: vectorMaterial,
      mesh: vectorMesh,
      texture: vectorTexture,
    };

    const hoverMaterial = new THREE.MeshBasicMaterial({
      color: 0x67e8f9,
      transparent: true,
      opacity: 0,
      depthTest: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const hoverMesh = new THREE.Mesh(
      new THREE.BufferGeometry(),
      hoverMaterial,
    );
    hoverMesh.visible = false;
    hoverMesh.renderOrder = 3;
    hoverMesh.userData = {
      kind: "single-hovered-plot",
    };
    planet.add(hoverMesh);

    const selectedMaterial = new THREE.MeshBasicMaterial({
      color: 0x22d3ee,
      transparent: true,
      opacity: 0,
      depthTest: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const selectedMesh = new THREE.Mesh(
      new THREE.BufferGeometry(),
      selectedMaterial,
    );
    selectedMesh.visible = false;
    selectedMesh.renderOrder = 4;
    selectedMesh.userData = {
      kind: "selected-plot",
    };
    planet.add(selectedMesh);

    const artworkMaterial = new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0,
      depthTest: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const artworkMesh = new THREE.Mesh(
      new THREE.BufferGeometry(),
      artworkMaterial,
    );
    artworkMesh.visible = false;
    artworkMesh.renderOrder = 5;
    artworkMesh.userData = {
      kind: "selected-plot-artwork",
      resolution: "10x10",
    };
    planet.add(artworkMesh);

    const gridLineMaterial = new THREE.LineBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0,
      depthTest: true,
      depthWrite: false,
    });
    const gridLines = new THREE.LineSegments(
      new THREE.BufferGeometry(),
      gridLineMaterial,
    );
    gridLines.visible = false;
    gridLines.renderOrder = 2;
    gridLines.userData = {
      kind: "lightweight-equirectangular-guide",
    };
    planet.add(gridLines);
    const purchaseGuide: PurchaseGuide = {
      bucket: "",
      hoverBucket: "",
      hoverMaterial,
      hoverMesh,
      lineMaterial: gridLineMaterial,
      lines: gridLines,
    };

    const atmosphereMaterial = new THREE.MeshBasicMaterial({
      color: 0xb7efff,
      transparent: true,
      opacity: 0.1,
      side: THREE.BackSide,
    });
    const atmosphere = new THREE.Mesh(
      new THREE.SphereGeometry(EARTH_RADIUS * 1.035, 96, 96),
      atmosphereMaterial,
    );
    scene.add(atmosphere);

    const ambientLight = new THREE.AmbientLight(0xcdeaff, 1.3);
    scene.add(ambientLight);

    const keyLight = new THREE.DirectionalLight(0xffffff, 2.4);
    keyLight.position.set(-3, 4, 5);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x68e1ff, 1.25);
    rimLight.position.set(4, -1, -3);
    scene.add(rimLight);

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const rotationVelocity = new THREE.Vector2();
    const dragState = {
      active: false,
      lastX: 0,
      lastY: 0,
      distance: 0,
    };
    const hoverState = {
      inside: false,
    };
    const viewRotation = {
      active: false,
      current: 0,
      lastX: 0,
      target: 0,
    };
    const transition = {
      focus: modeRef.current === "home" ? 0 : 1,
      purchase: modeRef.current === "purchase" ? 1 : 0,
    };
    const cameraTarget = {
      z:
        modeRef.current === "home"
          ? IDLE_CAMERA_Z
          : modeRef.current === "purchase"
            ? PURCHASE_CAMERA_Z
            : EXPLORE_CAMERA_Z,
    };
    const plotFocus = {
      active: false,
      quaternion: new THREE.Quaternion(),
    };
    let renderedSelectedPlotId: number | null = null;
    let renderedArtworkKey = "";
    let handledResetViewRotationRequest =
      resetViewRotationRequestRef.current;
    let handledZoomToPlotRequest = zoomToPlotRequestRef.current;
    let previousMode = modeRef.current;

    const resize = () => {
      const { width, height } = container.getBoundingClientRect();
      const size = Math.max(1, Math.min(width, height));

      renderer.setSize(width, height);
      camera.aspect = width / height;
      camera.fov = size < 420 ? 44 : 38;
      camera.updateProjectionMatrix();

      renderer.domElement.style.width = `${width}px`;
      renderer.domElement.style.height = `${height}px`;
    };

    const updatePointer = (event: PointerEvent) => {
      const bounds = renderer.domElement.getBoundingClientRect();
      pointer.x = ((event.clientX - bounds.left) / bounds.width) * 2 - 1;
      pointer.y = -(((event.clientY - bounds.top) / bounds.height) * 2 - 1);
    };

    const isPlanetHit = (event: PointerEvent) => {
      updatePointer(event);
      return Boolean(
        getPlanetCoordinateAtPointer(
          raycaster,
          pointer,
          camera,
          earth,
          planet,
        ),
      );
    };

    const handlePointerDown = (event: PointerEvent) => {
      if (event.button === 1) {
        if (modeRef.current === "home") {
          return;
        }

        event.preventDefault();
        renderer.domElement.setPointerCapture(event.pointerId);
        viewRotation.active = true;
        viewRotation.lastX = event.clientX;
        return;
      }

      if (event.button !== 0) {
        return;
      }

      if (!isPlanetHit(event)) {
        return;
      }

      if (modeRef.current === "home") {
        onEnterExploreMode();
      }
      renderer.domElement.setPointerCapture(event.pointerId);
      plotFocus.active = false;
      dragState.active = true;
      dragState.lastX = event.clientX;
      dragState.lastY = event.clientY;
      dragState.distance = 0;
    };

    const handlePointerMove = (event: PointerEvent) => {
      updatePointer(event);
      hoverState.inside = true;

      if (viewRotation.active) {
        const deltaX = event.clientX - viewRotation.lastX;
        viewRotation.lastX = event.clientX;
        viewRotation.target = normalizeAngle(
          viewRotation.target + deltaX * 0.005,
        );
        return;
      }

      if (!dragState.active) {
        return;
      }

      const deltaX = event.clientX - dragState.lastX;
      const deltaY = event.clientY - dragState.lastY;
      dragState.lastX = event.clientX;
      dragState.lastY = event.clientY;
      dragState.distance += Math.hypot(deltaX, deltaY);
      const sensitivity = getDragSensitivity(camera.position.z);

      planet.rotation.y += deltaX * sensitivity.longitude;
      planet.rotation.x = THREE.MathUtils.clamp(
        planet.rotation.x + deltaY * sensitivity.latitude,
        -MAX_VERTICAL_ROTATION,
        MAX_VERTICAL_ROTATION,
      );
      rotationVelocity.set(
        deltaX * sensitivity.inertiaLongitude,
        deltaY * sensitivity.inertiaLatitude,
      );
    };

    const handlePointerUp = (event: PointerEvent) => {
      if (viewRotation.active && event.button === 1) {
        renderer.domElement.releasePointerCapture(event.pointerId);
        viewRotation.active = false;
        return;
      }

      if (!dragState.active) {
        return;
      }

      renderer.domElement.releasePointerCapture(event.pointerId);
      dragState.active = false;

      if (
        dragState.distance <= 4 &&
        modeRef.current === "purchase" &&
        getPurchaseGridOpacity(camera.position.z) > 0.25
      ) {
        updatePointer(event);
        const coordinate = getPlanetCoordinateAtPointer(
          raycaster,
          pointer,
          camera,
          earth,
          planet,
        );

        if (coordinate) {
          const plotIndex = coordinateToPlotIndex(coordinate);
          const sampledPlot = samplePlot(
            plotIndex.sheetX,
            plotIndex.sheetY,
            pointInAnyLandPolygon,
          );
          const plot: PlotOwnershipRecord = {
            plot_id: sampledPlot.plot_id,
            sheet_x: sampledPlot.sheet_x,
            sheet_y: sampledPlot.sheet_y,
            land_coverage_percent: sampledPlot.land_coverage_percent,
            base_price: sampledPlot.base_price,
            final_price: sampledPlot.final_price,
            availability_status: sampledPlot.availability_status,
            plot_zone: sampledPlot.plot_zone,
          };
          onSelectPlot(plot);
        }
      }
    };

    const handlePointerCancel = (event: PointerEvent) => {
      if (renderer.domElement.hasPointerCapture(event.pointerId)) {
        renderer.domElement.releasePointerCapture(event.pointerId);
      }
      dragState.active = false;
      viewRotation.active = false;
      rotationVelocity.set(0, 0);
    };

    const handlePointerLeave = () => {
      hoverState.inside = false;
    };

    const handleWheel = (event: WheelEvent) => {
      if (modeRef.current === "home") {
        return;
      }

      event.preventDefault();
      plotFocus.active = false;
      cameraTarget.z = THREE.MathUtils.clamp(
        cameraTarget.z + event.deltaY * getWheelSensitivity(camera.position.z),
        MIN_CAMERA_Z,
        MAX_CAMERA_Z,
      );
    };

    const handleAuxClick = (event: MouseEvent) => {
      if (event.button === 1 && modeRef.current !== "home") {
        event.preventDefault();
      }
    };

    renderer.domElement.addEventListener("pointerdown", handlePointerDown);
    renderer.domElement.addEventListener("pointermove", handlePointerMove);
    renderer.domElement.addEventListener("pointerup", handlePointerUp);
    renderer.domElement.addEventListener("pointercancel", handlePointerCancel);
    renderer.domElement.addEventListener("pointerleave", handlePointerLeave);
    renderer.domElement.addEventListener("auxclick", handleAuxClick);
    renderer.domElement.addEventListener("wheel", handleWheel, {
      passive: false,
    });
    window.addEventListener("resize", resize);
    resize();

    let animationFrame = 0;
    let previousTime = performance.now();

    const animate = (time: number) => {
      const delta = Math.min((time - previousTime) / 1000, 0.05);
      previousTime = time;

      const currentMode = modeRef.current;
      const currentSelectedPlot = selectedPlotRef.current;
      const currentArtwork = selectedArtworkRef.current;

      if (
        resetViewRotationRequestRef.current !==
        handledResetViewRotationRequest
      ) {
        viewRotation.target = 0;
        viewRotation.active = false;
        handledResetViewRotationRequest =
          resetViewRotationRequestRef.current;
      }

      if (currentSelectedPlot?.plot_id !== renderedSelectedPlotId) {
        selectedMesh.geometry.dispose();
        artworkMesh.geometry.dispose();

        if (currentSelectedPlot) {
          selectedMesh.geometry = createPlotSurfaceGeometry(
            currentSelectedPlot.sheet_x,
            currentSelectedPlot.sheet_y,
            SELECTED_RADIUS,
          );
          selectedMesh.visible = true;
          artworkMesh.geometry = createPlotSurfaceGeometry(
            currentSelectedPlot.sheet_x,
            currentSelectedPlot.sheet_y,
            ARTWORK_RADIUS,
          );
          renderedSelectedPlotId = currentSelectedPlot.plot_id;
        } else {
          selectedMesh.geometry = new THREE.BufferGeometry();
          artworkMesh.geometry = new THREE.BufferGeometry();
          selectedMesh.visible = false;
          artworkMesh.visible = false;
          renderedSelectedPlotId = null;
        }
      }

      const nextArtworkKey =
        currentSelectedPlot && currentArtwork
          ? `${currentSelectedPlot.plot_id}:${currentArtwork.join(",")}`
          : "";

      if (nextArtworkKey !== renderedArtworkKey) {
        artworkMaterial.map?.dispose();
        artworkMaterial.map = currentArtwork
          ? createArtworkTexture(currentArtwork)
          : null;
        artworkMaterial.needsUpdate = true;
        renderedArtworkKey = nextArtworkKey;
      }

      if (
        zoomToPlotRequestRef.current !== handledZoomToPlotRequest &&
        currentSelectedPlot
      ) {
        plotFocus.quaternion.copy(
          getQuaternionForCoordinate(getPlotCenter(currentSelectedPlot)),
        );
        plotFocus.active = true;
        cameraTarget.z = PLOT_FOCUS_CAMERA_Z;
        rotationVelocity.set(0, 0);
        handledZoomToPlotRequest = zoomToPlotRequestRef.current;
      }

      if (currentMode !== previousMode) {
        if (currentMode === "home") {
          cameraTarget.z = IDLE_CAMERA_Z;
        } else if (previousMode === "home") {
          cameraTarget.z = EXPLORE_CAMERA_Z;
        }
        previousMode = currentMode;
      }

      const targetFocus = currentMode === "home" ? 0 : 1;
      const targetPurchase = currentMode === "purchase" ? 1 : 0;
      transition.focus = THREE.MathUtils.lerp(
        transition.focus,
        targetFocus,
        targetFocus > transition.focus ? 0.045 : 0.06,
      );
      transition.purchase = THREE.MathUtils.lerp(
        transition.purchase,
        targetPurchase,
        targetPurchase > transition.purchase ? 0.04 : 0.08,
      );
      const easedFocus = easeInOutCubic(transition.focus);

      if (currentMode === "home") {
        cameraTarget.z = IDLE_CAMERA_Z;
        viewRotation.target = 0;
      }

      const viewRotationDelta = normalizeAngle(
        viewRotation.target - viewRotation.current,
      );
      viewRotation.current = normalizeAngle(
        viewRotation.current + viewRotationDelta * 0.16,
      );
      camera.rotation.z = viewRotation.current;

      if (plotFocus.active && !dragState.active) {
        planet.quaternion.slerp(plotFocus.quaternion, 0.075);

        if (planet.quaternion.angleTo(plotFocus.quaternion) < 0.0001) {
          planet.quaternion.copy(plotFocus.quaternion);
          plotFocus.active = false;
        }
      } else if (currentMode === "home" && !dragState.active) {
        planet.rotation.y += delta * 0.105;
      } else if (!dragState.active) {
        planet.rotation.y += rotationVelocity.x;
        planet.rotation.x = THREE.MathUtils.clamp(
          planet.rotation.x + rotationVelocity.y,
          -MAX_VERTICAL_ROTATION,
          MAX_VERTICAL_ROTATION,
        );
        rotationVelocity.multiplyScalar(0.92);
      }

      camera.position.z = THREE.MathUtils.lerp(camera.position.z, cameraTarget.z, 0.065);

      planet.scale.setScalar(1);
      atmosphere.scale.setScalar(THREE.MathUtils.lerp(1, 1.04, easedFocus));
      atmosphereMaterial.opacity = THREE.MathUtils.lerp(
        atmosphereMaterial.opacity,
        THREE.MathUtils.lerp(
          0.1,
          0,
          getVectorSurfaceOpacity(camera.position.z),
        ),
        0.08,
      );
      atmosphere.visible = atmosphereMaterial.opacity > 0.004;

      coastlineMaterial.opacity = THREE.MathUtils.lerp(
        coastlineMaterial.opacity,
        currentMode === "home"
          ? 0.07
          : THREE.MathUtils.lerp(
              0.13,
              0.28,
              getVectorSurfaceOpacity(camera.position.z),
            ),
        0.06,
      );
      countryBorderMaterial.opacity = THREE.MathUtils.lerp(
        countryBorderMaterial.opacity,
        currentMode === "home"
          ? 0.11
          : THREE.MathUtils.lerp(
              0.18,
              0.28,
              getVectorSurfaceOpacity(camera.position.z),
            ),
        0.06,
      );
      selectedMaterial.opacity = THREE.MathUtils.lerp(
        selectedMaterial.opacity,
        currentSelectedPlot && currentMode === "purchase" ? 0.5 : 0,
        0.1,
      );
      if (currentSelectedPlot) {
        selectedMaterial.color.set(
          currentSelectedPlot.plot_zone === "no_plot_zone"
            ? 0xf59e0b
            : currentSelectedPlot.plot_zone === "ocean"
              ? 0x64748b
              : currentSelectedPlot.availability_status === "available"
                ? 0x22d3ee
                : 0xfb7185,
        );
      }
      selectedMesh.visible =
        Boolean(currentSelectedPlot) && selectedMaterial.opacity > 0.006;
      artworkMaterial.opacity = THREE.MathUtils.lerp(
        artworkMaterial.opacity,
        currentSelectedPlot && currentArtwork && currentMode === "purchase"
          ? 0.96
          : 0,
        0.1,
      );
      artworkMesh.visible = artworkMaterial.opacity > 0.006;

      const visibleCenter = getVisibleCenter(planet);
      const vectorOpacity =
        currentMode === "home"
          ? 0
          : getVectorSurfaceOpacity(camera.position.z);

      if (vectorOpacity > 0.001) {
        updateLocalVectorSurface(
          localVectorSurface,
          visibleCenter,
          camera.position.z,
        );
      }
      localVectorSurface.material.opacity = THREE.MathUtils.lerp(
        localVectorSurface.material.opacity,
        vectorOpacity,
        0.08,
      );
      localVectorSurface.mesh.visible =
        localVectorSurface.material.opacity > 0.006;

      const gridOpacity =
        currentMode === "purchase"
          ? getPurchaseGridOpacity(camera.position.z) *
            easeInOutCubic(transition.purchase)
          : 0;

      if (gridOpacity > 0.001) {
        const centerPlot = coordinateToPlotIndex(visibleCenter);
        const nextBucket = `${centerPlot.sheetX}:${centerPlot.sheetY}`;

        if (purchaseGuide.bucket !== nextBucket) {
          purchaseGuide.lines.geometry.dispose();
          purchaseGuide.lines.geometry =
            createPurchaseGuideGeometry(visibleCenter);
          purchaseGuide.bucket = nextBucket;
        }

        purchaseGuide.lineMaterial.opacity = THREE.MathUtils.lerp(
          purchaseGuide.lineMaterial.opacity,
          gridOpacity * 0.42,
          0.055,
        );
        purchaseGuide.hoverMaterial.opacity = THREE.MathUtils.lerp(
          purchaseGuide.hoverMaterial.opacity,
          gridOpacity * 0.34,
          0.055,
        );

        if (hoverState.inside && !dragState.active) {
          const hoverCoordinate = getPlanetCoordinateAtPointer(
            raycaster,
            pointer,
            camera,
            earth,
            planet,
          );
          updateHoveredPlot(purchaseGuide, hoverCoordinate);
        } else {
          purchaseGuide.hoverMesh.visible = false;
        }
      } else {
        purchaseGuide.lineMaterial.opacity = THREE.MathUtils.lerp(
          purchaseGuide.lineMaterial.opacity,
          0,
          0.08,
        );
        purchaseGuide.hoverMaterial.opacity = THREE.MathUtils.lerp(
          purchaseGuide.hoverMaterial.opacity,
          0,
          0.08,
        );
        purchaseGuide.hoverMesh.visible = false;
      }
      purchaseGuide.lines.visible =
        purchaseGuide.lineMaterial.opacity > 0.006;

      renderer.render(scene, camera);
      animationFrame = window.requestAnimationFrame(animate);
    };

    animationFrame = window.requestAnimationFrame(animate);

    return () => {
      window.cancelAnimationFrame(animationFrame);
      window.removeEventListener("resize", resize);
      renderer.domElement.removeEventListener("pointerdown", handlePointerDown);
      renderer.domElement.removeEventListener("pointermove", handlePointerMove);
      renderer.domElement.removeEventListener("pointerup", handlePointerUp);
      renderer.domElement.removeEventListener(
        "pointercancel",
        handlePointerCancel,
      );
      renderer.domElement.removeEventListener(
        "pointerleave",
        handlePointerLeave,
      );
      renderer.domElement.removeEventListener("auxclick", handleAuxClick);
      renderer.domElement.removeEventListener("wheel", handleWheel);

      purchaseGuide.lines.geometry.dispose();
      purchaseGuide.hoverMesh.geometry.dispose();
      purchaseGuide.lineMaterial.dispose();
      purchaseGuide.hoverMaterial.dispose();
      selectedMesh.geometry.dispose();
      selectedMaterial.dispose();
      artworkMesh.geometry.dispose();
      artworkMaterial.map?.dispose();
      artworkMaterial.dispose();
      localVectorSurface.mesh.geometry.dispose();
      localVectorSurface.material.dispose();
      localVectorSurface.texture.dispose();
      coastlines.geometry.dispose();
      coastlineMaterial.dispose();
      countryBorders.geometry.dispose();
      countryBorderMaterial.dispose();

      earth.geometry.dispose();
      earthMaterial.dispose();
      earthTexture.dispose();
      atmosphere.geometry.dispose();
      atmosphereMaterial.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [onEnterExploreMode, onSelectPlot]);

  return (
    <div className="relative h-full w-full bg-transparent">
      <div ref={containerRef} className="h-full w-full touch-none" />
    </div>
  );
}
