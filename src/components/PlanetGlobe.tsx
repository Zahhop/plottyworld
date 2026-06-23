"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";
import { feature } from "topojson-client";
import type { FeatureCollection, MultiPolygon, Polygon } from "geojson";
import landAtlas from "world-atlas/land-10m.json";
import type { ExperienceMode } from "@/components/HomeExperience";

type Coordinate = [longitude: number, latitude: number];

type LandPolygon = {
  rings: Coordinate[][];
  bounds: {
    minLongitude: number;
    maxLongitude: number;
    minLatitude: number;
    maxLatitude: number;
  };
};

type DynamicGrid = {
  cellDegrees: number | null;
  bucket: string;
  material: THREE.LineBasicMaterial;
  lines: THREE.LineSegments;
};

type PlanetGlobeProps = {
  mode: ExperienceMode;
  onEnterExploreMode: () => void;
};

const EARTH_RADIUS = 2;
const COASTLINE_RADIUS = 2.004;
const GRID_RADIUS = 2.008;
const IDLE_CAMERA_Z = 8.4;
const EXPLORE_CAMERA_Z = 3.45;
const PURCHASE_CAMERA_Z = 3.2;
const MIN_CAMERA_Z = 2.025;
const MAX_CAMERA_Z = 8.4;
const TARGET_TEXTURE_WIDTH = 8192;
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

function normalizeLongitude(longitude: number) {
  return ((((longitude + 180) % 360) + 360) % 360) - 180;
}

function vectorToCoordinate(point: THREE.Vector3): Coordinate {
  const normalized = point.clone().normalize();
  const latitude = THREE.MathUtils.radToDeg(Math.asin(normalized.y));
  const theta = Math.atan2(normalized.z, -normalized.x);

  return [normalizeLongitude(THREE.MathUtils.radToDeg(theta) - 180), latitude];
}

function pointInAnyLandPolygon(point: Coordinate) {
  return LAND_POLYGONS.some((polygon) => {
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

function findNearestLocalLandCenter(center: Coordinate, maxDistanceDegrees: number) {
  if (pointInAnyLandPolygon(center)) {
    return center;
  }

  for (let radius = 0.05; radius <= maxDistanceDegrees; radius += 0.05) {
    const sampleCount = Math.max(8, Math.ceil(radius * 48));

    for (let index = 0; index < sampleCount; index++) {
      const angle = (index / sampleCount) * Math.PI * 2;
      const candidate: Coordinate = [
        normalizeLongitude(center[0] + Math.cos(angle) * radius),
        THREE.MathUtils.clamp(center[1] + Math.sin(angle) * radius, -84, 84),
      ];

      if (pointInAnyLandPolygon(candidate)) {
        return candidate;
      }
    }
  }

  return null;
}

function getPurchaseGridLod(cameraZ: number) {
  if (cameraZ > 2.072) {
    return null;
  }

  if (cameraZ > 2.052) {
    return {
      kind: "block-guide",
      cellDegrees: 0.012,
      halfLongitudeSpan: 0.06,
      halfLatitudeSpan: 0.045,
      opacity: 0.12,
    };
  }

  if (cameraZ > 2.035) {
    return {
      kind: "small-cell",
      cellDegrees: 0.006,
      halfLongitudeSpan: 0.032,
      halfLatitudeSpan: 0.024,
      opacity: 0.18,
    };
  }

  return {
    kind: "fine-block-cell",
    cellDegrees: 0.0025,
    halfLongitudeSpan: 0.015,
    halfLatitudeSpan: 0.012,
    opacity: 0.24,
  };
}

function getLocalGridWindow(cellDegrees: number) {
  if (cellDegrees <= 0.0025) {
    return {
      halfLongitudeSpan: 0.015,
      halfLatitudeSpan: 0.012,
    };
  }

  if (cellDegrees <= 0.006) {
    return {
      halfLongitudeSpan: 0.032,
      halfLatitudeSpan: 0.024,
    };
  }

  return {
    halfLongitudeSpan: 0.06,
    halfLatitudeSpan: 0.045,
  };
}

function getCloseZoomRatio(cameraZ: number) {
  return 1 - THREE.MathUtils.smoothstep(cameraZ, MIN_CAMERA_Z, 3.25);
}

function getDragSensitivity(cameraZ: number) {
  const closeZoom = getCloseZoomRatio(cameraZ);

  return {
    longitude: THREE.MathUtils.lerp(0.006, 0.0008, closeZoom),
    latitude: THREE.MathUtils.lerp(0.004, 0.00058, closeZoom),
    inertiaLongitude: THREE.MathUtils.lerp(0.0008, 0.000035, closeZoom),
    inertiaLatitude: THREE.MathUtils.lerp(0.0005, 0.000025, closeZoom),
  };
}

function getWheelSensitivity(cameraZ: number) {
  return THREE.MathUtils.lerp(0.0025, 0.00018, getCloseZoomRatio(cameraZ));
}

function createLocalGridGeometry(center: Coordinate, cellDegrees: number) {
  const vertices: number[] = [];
  const { halfLongitudeSpan, halfLatitudeSpan } =
    getLocalGridWindow(cellDegrees);
  const segments = cellDegrees <= 0.0025 ? 1 : 2;

  const pushLine = (from: Coordinate, to: Coordinate) => {
    for (let step = 0; step < segments; step++) {
      const startRatio = step / segments;
      const endRatio = (step + 1) / segments;
      const midpointRatio = (startRatio + endRatio) / 2;
      const midpoint: Coordinate = [
        THREE.MathUtils.lerp(from[0], to[0], midpointRatio),
        THREE.MathUtils.lerp(from[1], to[1], midpointRatio),
      ];

      if (!pointInAnyLandPolygon([normalizeLongitude(midpoint[0]), midpoint[1]])) {
        continue;
      }

      const start: Coordinate = [
        THREE.MathUtils.lerp(from[0], to[0], startRatio),
        THREE.MathUtils.lerp(from[1], to[1], startRatio),
      ];
      const end: Coordinate = [
        THREE.MathUtils.lerp(from[0], to[0], endRatio),
        THREE.MathUtils.lerp(from[1], to[1], endRatio),
      ];
      const startPoint = toSpherePoint(start, GRID_RADIUS);
      const endPoint = toSpherePoint(end, GRID_RADIUS);

      vertices.push(
        startPoint.x,
        startPoint.y,
        startPoint.z,
        endPoint.x,
        endPoint.y,
        endPoint.z,
      );
    }
  };

  const rawMinLongitude =
    Math.floor((center[0] - halfLongitudeSpan) / cellDegrees) * cellDegrees;
  const rawMaxLongitude =
    Math.ceil((center[0] + halfLongitudeSpan) / cellDegrees) * cellDegrees;
  const minLatitude = Math.max(
    -84,
    Math.floor((center[1] - halfLatitudeSpan) / cellDegrees) * cellDegrees,
  );
  const maxLatitude = Math.min(
    84,
    Math.ceil((center[1] + halfLatitudeSpan) / cellDegrees) * cellDegrees,
  );

  for (
    let longitude = rawMinLongitude;
    longitude < rawMaxLongitude;
    longitude += cellDegrees
  ) {
    for (
      let latitude = minLatitude;
      latitude < maxLatitude;
      latitude += cellDegrees
    ) {
      const cellCenter: Coordinate = [
        normalizeLongitude(longitude + cellDegrees / 2),
        latitude + cellDegrees / 2,
      ];

      if (!pointInAnyLandPolygon(cellCenter)) {
        continue;
      }

      pushLine([longitude, latitude], [longitude + cellDegrees, latitude]);
      pushLine([longitude + cellDegrees, latitude], [
        longitude + cellDegrees,
        latitude + cellDegrees,
      ]);
      pushLine([longitude + cellDegrees, latitude + cellDegrees], [
        longitude,
        latitude + cellDegrees,
      ]);
      pushLine([longitude, latitude + cellDegrees], [longitude, latitude]);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(vertices, 3),
  );

  return geometry;
}

function easeInOutCubic(value: number) {
  return value < 0.5
    ? 4 * value * value * value
    : 1 - Math.pow(-2 * value + 2, 3) / 2;
}

export function PlanetGlobe({ mode, onEnterExploreMode }: PlanetGlobeProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const modeRef = useRef(mode);

  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);

  useEffect(() => {
    if (!containerRef.current) {
      return;
    }

    const container = containerRef.current;
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(38, 1, 0.001, 100);
    camera.position.set(0, 0, IDLE_CAMERA_Z);

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      preserveDrawingBuffer: true,
      powerPreference: "high-performance",
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2.5));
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

    const gridMaterial = new THREE.LineBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const gridLines = new THREE.LineSegments(
      new THREE.BufferGeometry(),
      gridMaterial,
    );
    gridLines.visible = false;
    gridLines.userData = {
      kind: "local-purchase-grid",
      supplyTarget: "Designed for future ownership supply near 10M cells.",
    };
    planet.add(gridLines);
    const dynamicGrid: DynamicGrid = {
      cellDegrees: null,
      bucket: "",
      material: gridMaterial,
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
      raycaster.setFromCamera(pointer, camera);
      return raycaster.intersectObject(earth).length > 0;
    };

    const handlePointerDown = (event: PointerEvent) => {
      if (!isPlanetHit(event)) {
        return;
      }

      if (modeRef.current === "home") {
        onEnterExploreMode();
      }
      renderer.domElement.setPointerCapture(event.pointerId);
      dragState.active = true;
      dragState.lastX = event.clientX;
      dragState.lastY = event.clientY;
    };

    const handlePointerMove = (event: PointerEvent) => {
      if (!dragState.active) {
        return;
      }

      const deltaX = event.clientX - dragState.lastX;
      const deltaY = event.clientY - dragState.lastY;
      dragState.lastX = event.clientX;
      dragState.lastY = event.clientY;
      const sensitivity = getDragSensitivity(camera.position.z);

      planet.rotation.y += deltaX * sensitivity.longitude;
      planet.rotation.x = THREE.MathUtils.clamp(
        planet.rotation.x + deltaY * sensitivity.latitude,
        -0.95,
        0.95,
      );
      rotationVelocity.set(
        deltaX * sensitivity.inertiaLongitude,
        deltaY * sensitivity.inertiaLatitude,
      );
    };

    const handlePointerUp = (event: PointerEvent) => {
      if (!dragState.active) {
        return;
      }

      renderer.domElement.releasePointerCapture(event.pointerId);
      dragState.active = false;
    };

    const handleWheel = (event: WheelEvent) => {
      if (modeRef.current === "home") {
        return;
      }

      event.preventDefault();
      cameraTarget.z = THREE.MathUtils.clamp(
        cameraTarget.z + event.deltaY * getWheelSensitivity(camera.position.z),
        MIN_CAMERA_Z,
        MAX_CAMERA_Z,
      );
    };

    renderer.domElement.addEventListener("pointerdown", handlePointerDown);
    renderer.domElement.addEventListener("pointermove", handlePointerMove);
    renderer.domElement.addEventListener("pointerup", handlePointerUp);
    renderer.domElement.addEventListener("pointercancel", handlePointerUp);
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
      }

      if (currentMode === "home" && !dragState.active) {
        planet.rotation.y += delta * 0.105;
      } else if (!dragState.active) {
        planet.rotation.y += rotationVelocity.x;
        planet.rotation.x = THREE.MathUtils.clamp(
          planet.rotation.x + rotationVelocity.y,
          -0.95,
          0.95,
        );
        rotationVelocity.multiplyScalar(0.92);
      }

      camera.position.z = THREE.MathUtils.lerp(camera.position.z, cameraTarget.z, 0.065);

      planet.scale.setScalar(1);
      atmosphere.scale.setScalar(THREE.MathUtils.lerp(1, 1.04, easedFocus));
      atmosphereMaterial.opacity = THREE.MathUtils.lerp(
        atmosphereMaterial.opacity,
        THREE.MathUtils.lerp(0.1, 0, getCloseZoomRatio(camera.position.z)),
        0.08,
      );
      atmosphere.visible = atmosphereMaterial.opacity > 0.004;

      coastlineMaterial.opacity = THREE.MathUtils.lerp(
        coastlineMaterial.opacity,
        currentMode === "home" ? 0.07 : 0.13,
        0.06,
      );

      const lod =
        currentMode === "purchase" ? getPurchaseGridLod(camera.position.z) : null;

      if (lod) {
        const visibleDirection = new THREE.Vector3(0, 0, 1).applyQuaternion(
          planet.quaternion.clone().invert(),
        );
        const visibleCenter = vectorToCoordinate(visibleDirection);
        const gridCenter = findNearestLocalLandCenter(
          visibleCenter,
          Math.max(lod.halfLongitudeSpan, lod.halfLatitudeSpan),
        );

        if (!gridCenter) {
          dynamicGrid.material.opacity = THREE.MathUtils.lerp(
            dynamicGrid.material.opacity,
            0,
            0.08,
          );
          dynamicGrid.lines.visible = dynamicGrid.material.opacity > 0.006;
          renderer.render(scene, camera);
          animationFrame = window.requestAnimationFrame(animate);
          return;
        }

        const longitudeBucket =
          Math.round(gridCenter[0] / lod.cellDegrees) * lod.cellDegrees;
        const latitudeBucket =
          Math.round(gridCenter[1] / lod.cellDegrees) * lod.cellDegrees;
        const nextBucket = `${lod.kind}:${longitudeBucket.toFixed(3)}:${latitudeBucket.toFixed(3)}`;

        if (
          dynamicGrid.cellDegrees !== lod.cellDegrees ||
          dynamicGrid.bucket !== nextBucket
        ) {
          const nextGeometry = createLocalGridGeometry(
            [longitudeBucket, latitudeBucket],
            lod.cellDegrees,
          );
          dynamicGrid.lines.geometry.dispose();
          dynamicGrid.lines.geometry = nextGeometry;
          dynamicGrid.cellDegrees = lod.cellDegrees;
          dynamicGrid.bucket = nextBucket;
        }

        dynamicGrid.material.opacity = THREE.MathUtils.lerp(
          dynamicGrid.material.opacity,
          lod.opacity * easeInOutCubic(transition.purchase),
          0.055,
        );
      } else {
        dynamicGrid.material.opacity = THREE.MathUtils.lerp(
          dynamicGrid.material.opacity,
          0,
          0.08,
        );
      }
      dynamicGrid.lines.visible = dynamicGrid.material.opacity > 0.006;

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
      renderer.domElement.removeEventListener("pointercancel", handlePointerUp);
      renderer.domElement.removeEventListener("wheel", handleWheel);

      dynamicGrid.lines.geometry.dispose();
      dynamicGrid.material.dispose();
      coastlines.geometry.dispose();
      coastlineMaterial.dispose();

      earth.geometry.dispose();
      earthMaterial.dispose();
      earthTexture.dispose();
      atmosphere.geometry.dispose();
      atmosphereMaterial.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [onEnterExploreMode]);

  return (
    <div className="relative h-full w-full bg-transparent">
      <div ref={containerRef} className="h-full w-full touch-none" />
    </div>
  );
}
