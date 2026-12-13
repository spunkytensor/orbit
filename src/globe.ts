// SPDX-FileCopyrightText: 2026 Matt Curfman, Spunky Tensor LLC
// SPDX-License-Identifier: Apache-2.0

import {
  Viewer,
  Cartesian2,
  Cartesian3,
  Math as CesiumMath,
  Color,
  Credit,
  CreditDisplay,
  EllipsoidTerrainProvider,
  ArcGisMapServerImageryProvider,
  TileMapServiceImageryProvider,
  buildModuleUrl,
  UrlTemplateImageryProvider,
  WebMercatorTilingScheme,
  ImageryLayer,
  SplitDirection,
  ClockStep,
  JulianDate,
  EllipsoidGeodesic,
  PerspectiveFrustum,
  CameraEventType,
  ScreenSpaceEventType,
  type ScreenSpaceEventHandler,
  type Camera,
  Transforms,
  Matrix4,
  Material,
  PointPrimitiveCollection,
  PolylineCollection,
  PrimitiveCollection,
  Primitive,
  GeometryInstance,
  PolygonGeometry,
  PolygonHierarchy,
  ColorGeometryInstanceAttribute,
  PerInstanceColorAppearance,
  LabelCollection,
  LabelStyle,
  HorizontalOrigin,
  Occluder,
  BoundingSphere,
} from "cesium";
import { SmoothZoom, wheelZoomFactor, pinchZoomFactor } from "./zoom";
import { createMoonFill, moonPosition } from "./moon";
import {
  createBlackMarbleProvider,
  dawnLongitude,
  nightLightsAlpha,
  subsolarPoint,
} from "./sunlight";
import {
  CRAFTS,
  fetchLiveElements,
  propagateOrbit,
  sampleFootprintCircle,
  sampleOrbitArc,
  type OrbitalElements,
  type SatelliteState,
} from "./satellites";
import {
  ECLIPSE_EVENTS,
  computeEclipseShadow,
  computeLunarTelemetry,
  sampleEclipsePath,
  type EclipseEvent,
  type EclipseShadow,
  type LunarTelemetry,
} from "./eclipse";
import {
  SCALE_SHAPES,
  computeAntipode,
  projectGeodesicRing,
  sampleAntipodeArc,
  type AntipodeResult,
  type ScaleShape,
} from "./compare";
import {
  SPECTRAL_LAYERS,
  createSpectralProvider,
  recentGibsDates,
  type SpectralLayerDef,
} from "./spectral";

/** Signed rotation about the viewing ray that puts geodetic north screen-up. */
export function northAngle(camera: Camera, center: Cartesian3): number {
  const north = Matrix4.multiplyByPointAsVector(
    Transforms.eastNorthUpToFixedFrame(center),
    Cartesian3.UNIT_Y,
    new Cartesian3(),
  );
  // The camera basis projects north onto the screen without changing its ray.
  return Math.atan2(
    Cartesian3.dot(north, camera.rightWC),
    Cartesian3.dot(north, camera.upWC),
  );
}

export type ViewState = {
  latitude: number;
  longitude: number;
  altitude: number;
  heading: number;
  width: number | null;
};
export const HOME = { latitude: 22, longitude: 22, altitude: 19000000 };

export type ClockState = {
  time: JulianDate;
  live: boolean;
  speed: number;
  chaseDawn: boolean;
  nightLights: boolean;
};

export type SatelliteHudState = {
  enabled: boolean;
  craftId: string;
  cupola: boolean;
  liveElements: boolean;
  telemetry: SatelliteState | null;
};

export type EclipseHudState = {
  activeEvent: EclipseEvent | null;
  progress: number;
  playing: boolean;
  shadow: EclipseShadow | null;
  lunar: LunarTelemetry;
};

export type CompareHudState = {
  antipode: AntipodeResult | null;
  atAntipode: boolean;
  shape: ScaleShape | null;
  followView: boolean;
  shapeCenter: { latitude: number; longitude: number } | null;
};

export type SpectralHudState = {
  layer: SpectralLayerDef | null;
  dates: string[];
  dateIndex: number;
  splitMode: boolean;
  splitPosition: number;
};

export async function createGlobe(
  onView: (view: ViewState) => void,
  onError: (message: string) => void,
  onClock?: (clock: ClockState) => void,
  onSatellite?: (sat: SatelliteHudState) => void,
  onEclipse?: (eclipse: EclipseHudState) => void,
  onCompare?: (compare: CompareHudState) => void,
  onSpectral?: (spectral: SpectralHudState) => void,
) {
  // Orbit uses CesiumJS but does not connect to Cesium ion services.
  CreditDisplay.cesiumCredit = new Credit("", true);
  const viewer = new Viewer("globe", {
    baseLayer: false,
    terrainProvider: new EllipsoidTerrainProvider(),
    animation: false,
    timeline: false,
    geocoder: false,
    homeButton: false,
    baseLayerPicker: false,
    sceneModePicker: false,
    navigationHelpButton: false,
    fullscreenButton: false,
    selectionIndicator: false,
    infoBox: false,
    requestRenderMode: true,
    maximumRenderTimeChange: 60,
    creditContainer: "credits",
    showRenderLoopErrors: false,
  });
  const { scene, camera } = viewer;
  // The Moon label can be over 500,000 km away at lunar apogee when zoomed out.
  camera.frustum.far = 1000000000;
  viewer.clock.clockStep = ClockStep.SYSTEM_CLOCK;
  // This explorer owns camera navigation; sky double-clicks must not track entities.
  viewer.screenSpaceEventHandler.removeInputAction(ScreenSpaceEventType.LEFT_DOUBLE_CLICK);
  viewer.resolutionScale = Math.min(window.devicePixelRatio, 1.5);
  scene.backgroundColor = Color.fromCssColorString("#080c10");
  scene.globe.baseColor = Color.fromCssColorString("#153046");
  scene.globe.maximumScreenSpaceError = 1.5;
  scene.globe.tileCacheSize = 350;
  scene.globe.preloadAncestors = true;
  scene.globe.enableLighting = true;
  scene.globe.lightingFadeOutDistance = 300_000;
  scene.globe.lightingFadeInDistance = 1_500_000;
  scene.skyBox!.show = true;
  scene.globe.showGroundAtmosphere = false;
  scene.fog.enabled = false;
  scene.postProcessStages.fxaa.enabled = true;
  let nightLights: ImageryLayer | undefined;
  let nightLightsEnabled = true;
  let liveTime = true;
  let timeSpeed = 0;
  let chaseDawn = false;
  let chaseLatitude = 20;
  let chaseAltitude = 17_500_000;
  let lastSimTick = performance.now();
  let lastClockNotify = 0;
  const emitClock = (force = false) => {
    if (!onClock) return;
    const now = performance.now();
    if (!force && now - lastClockNotify < 100) return;
    lastClockNotify = now;
    onClock({
      time: JulianDate.clone(viewer.clock.currentTime),
      live: liveTime,
      speed: timeSpeed,
      chaseDawn,
      nightLights: nightLightsEnabled,
    });
  };
  const stopChaseDawn = () => {
    if (!chaseDawn) return;
    chaseDawn = false;
    emitClock(true);
  };
  const moonFill = scene.primitives.add(createMoonFill());
  const moonLabels = scene.primitives.add(new LabelCollection()) as LabelCollection;
  const moonLabel = moonLabels.add({
    text: "MOON",
    position: moonPosition(viewer.clock.currentTime),
    font: '12px "DM Sans", sans-serif',
    fillColor: Color.fromCssColorString("#b5e8d3"),
    outlineColor: Color.fromCssColorString("#080c10"),
    outlineWidth: 3,
    style: LabelStyle.FILL_AND_OUTLINE,
    horizontalOrigin: HorizontalOrigin.CENTER,
    pixelOffset: new Cartesian2(0, -18),
  });
  const earthOccluder = new Occluder(new BoundingSphere(Cartesian3.ZERO, 1), Cartesian3.ZERO);
  // Satellite tracking primitives (hidden when off; zero overhead until enabled)
  let satEnabled = false;
  let satCraftId = CRAFTS[0].id;
  let cupolaMode = false;
  let satLiveElements = false;
  let satElementsFetched = false;
  const craftElements = new Map<string, OrbitalElements>(
    CRAFTS.map((c) => [c.id, c.fallback]),
  );
  const satLines = scene.primitives.add(new PolylineCollection()) as PolylineCollection;
  const satPoints = scene.primitives.add(new PointPrimitiveCollection()) as PointPrimitiveCollection;
  const satLabels = scene.primitives.add(new LabelCollection()) as LabelCollection;
  const satTrackLine = satLines.add({
    positions: [],
    width: 3,
    material: Material.fromType("PolylineGlow", {
      glowPower: 0.25,
      color: Color.fromCssColorString("#9de0bd"),
    }),
    show: false,
  });
  const satFootprintLine = satLines.add({
    positions: [],
    width: 1.5,
    material: Material.fromType("Color", {
      color: Color.fromCssColorString("#9de0bd").withAlpha(0.55),
    }),
    show: false,
  });
  const satNadirLine = satLines.add({
    positions: [],
    width: 1.2,
    material: Material.fromType("Color", {
      color: Color.fromCssColorString("#9de0bd").withAlpha(0.4),
    }),
    show: false,
  });
  const satMarkers = new Map(
    CRAFTS.map((craft) => {
      const color = Color.fromCssColorString(craft.color);
      const point = satPoints.add({
        position: Cartesian3.ZERO,
        pixelSize: 7,
        color,
        outlineColor: Color.fromCssColorString("#080c10"),
        outlineWidth: 2,
        show: false,
      });
      const label = satLabels.add({
        text: craft.shortName,
        position: Cartesian3.ZERO,
        font: '11px "Space Grotesk", sans-serif',
        fillColor: color,
        outlineColor: Color.fromCssColorString("#080c10"),
        outlineWidth: 3,
        style: LabelStyle.FILL_AND_OUTLINE,
        horizontalOrigin: HorizontalOrigin.CENTER,
        pixelOffset: new Cartesian2(0, -14),
        show: false,
      });
      return [craft.id, { craft, point, label }] as const;
    }),
  );
  let lastTrackEpochSeconds = -Infinity;
  let lastTrackCraftId = "";
  let lastSatHudNotify = 0;
  let lastSatTelemetry: SatelliteState | null = null;
  let satTickTimer: ReturnType<typeof setInterval> | null = null;

  const emitSatHud = (force = false) => {
    if (!onSatellite) return;
    const now = performance.now();
    if (!force && now - lastSatHudNotify < 200) return;
    lastSatHudNotify = now;
    onSatellite({
      enabled: satEnabled,
      craftId: satCraftId,
      cupola: cupolaMode,
      liveElements: satLiveElements,
      telemetry: lastSatTelemetry,
    });
  };

  const exitCupola = (flyBack = false) => {
    if (!cupolaMode) return;
    cupolaMode = false;
    scene.globe.showGroundAtmosphere = false;
    if (flyBack && lastSatTelemetry) {
      camera.flyTo({
        destination: Cartesian3.fromDegrees(
          lastSatTelemetry.longitude,
          lastSatTelemetry.latitude,
          11_500_000,
        ),
        orientation: { heading: 0, pitch: -Math.PI / 2, roll: 0 },
        duration: matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 1.4,
      });
    }
    scene.requestRender();
    emitSatHud(true);
  };

  const updateSatellites = (time: JulianDate) => {
    if (!satEnabled) {
      satTrackLine.show = false;
      satFootprintLine.show = false;
      satNadirLine.show = false;
      for (const m of satMarkers.values()) {
        m.point.show = false;
        m.label.show = false;
      }
      return;
    }
    const camScaled = scene.globe.ellipsoid.transformPositionToScaledSpace(
      camera.positionWC,
    );
    earthOccluder.cameraPosition = camScaled;
    let selectedState: SatelliteState | null = null;
    for (const [id, marker] of satMarkers) {
      const elements = craftElements.get(id)!;
      const state = propagateOrbit(elements, time);
      const isSelected = id === satCraftId;
      marker.point.position = state.position;
      marker.point.pixelSize = isSelected ? 10 : 6;
      marker.label.position = state.position;
      const visible =
        !cupolaMode || !isSelected
          ? earthOccluder.isPointVisible(
              scene.globe.ellipsoid.transformPositionToScaledSpace(
                state.position,
              ),
            )
          : false;
      marker.point.show = visible;
      marker.label.show = visible;
      if (isSelected) selectedState = state;
    }
    lastSatTelemetry = selectedState;
    if (selectedState) {
      const craft = CRAFTS.find((c) => c.id === satCraftId)!;
      const color = Color.fromCssColorString(craft.color);
      const timeSeconds = time.dayNumber * 86400 + time.secondsOfDay;
      if (
        lastTrackCraftId !== satCraftId ||
        Math.abs(timeSeconds - lastTrackEpochSeconds) > 15
      ) {
        lastTrackCraftId = satCraftId;
        lastTrackEpochSeconds = timeSeconds;
        satTrackLine.positions = sampleOrbitArc(
          craftElements.get(satCraftId)!,
          time,
          20,
          75,
          1,
        );
        satTrackLine.material = Material.fromType("PolylineGlow", {
          glowPower: 0.25,
          color,
        });
      }
      satTrackLine.show = !cupolaMode;
      satFootprintLine.positions = sampleFootprintCircle(
        selectedState.latitude,
        selectedState.longitude,
        selectedState.footprintRadiusKm,
        64,
      );
      satFootprintLine.material = Material.fromType("Color", {
        color: color.withAlpha(0.5),
      });
      satFootprintLine.show = !cupolaMode;
      satNadirLine.positions = [
        selectedState.position,
        Cartesian3.fromDegrees(
          selectedState.longitude,
          selectedState.latitude,
          0,
        ),
      ];
      satNadirLine.material = Material.fromType("Color", {
        color: color.withAlpha(0.45),
      });
      satNadirLine.show = !cupolaMode;

      if (cupolaMode) {
        // Place camera at orbital altitude looking forward across the curved horizon limb.
        camera.setView({
          destination: Cartesian3.fromDegrees(
            selectedState.longitude,
            selectedState.latitude,
            (selectedState.altitudeKm + 35) * 1000,
          ),
          orientation: {
            heading: selectedState.headingRad,
            pitch: CesiumMath.toRadians(-23),
            roll: 0,
          },
        });
      }
    }
    emitSatHud();
  };

  // Eclipse shadow primitives (created only when an eclipse event is active)
  let activeEclipse: EclipseEvent | null = null;
  let eclipsePlaying = false;
  let lastEclipseShadowTime = -Infinity;
  let lastEclipseShadow: EclipseShadow | null = null;
  let lastEclipseHudNotify = 0;
  const eclipseShadows = scene.primitives.add(
    new PrimitiveCollection(),
  ) as PrimitiveCollection;
  const eclipseLines = scene.primitives.add(
    new PolylineCollection(),
  ) as PolylineCollection;
  const eclipsePathLine = eclipseLines.add({
    positions: [],
    width: 3.5,
    material: Material.fromType("PolylineGlow", {
      glowPower: 0.3,
      color: Color.fromCssColorString("#f5c878"),
    }),
    show: false,
  });
  const eclipseUmbraOutline = eclipseLines.add({
    positions: [],
    width: 2.5,
    material: Material.fromType("PolylineGlow", {
      glowPower: 0.35,
      color: Color.fromCssColorString("#fbbf24"),
    }),
    show: false,
  });

  const makeShadowPolygon = (
    positions: Cartesian3[],
    height: number,
    color: Color,
  ) =>
    new Primitive({
      geometryInstances: new GeometryInstance({
        geometry: new PolygonGeometry({
          polygonHierarchy: new PolygonHierarchy(positions),
          height,
          vertexFormat: PerInstanceColorAppearance.FLAT_VERTEX_FORMAT,
        }),
        attributes: {
          color: ColorGeometryInstanceAttribute.fromColor(color),
        },
      }),
      appearance: new PerInstanceColorAppearance({
        flat: true,
        translucent: true,
        closed: false,
      }),
      asynchronous: false,
      allowPicking: false,
    });

  const eclipseProgressAt = (event: EclipseEvent, time: JulianDate) => {
    const start = JulianDate.fromIso8601(event.startIso);
    const end = JulianDate.fromIso8601(event.endIso);
    const span = JulianDate.secondsDifference(end, start);
    if (span <= 0) return 0.5;
    return CesiumMath.clamp(
      JulianDate.secondsDifference(time, start) / span,
      0,
      1,
    );
  };

  const emitEclipseHud = (force = false) => {
    if (!onEclipse) return;
    const now = performance.now();
    if (!force && now - lastEclipseHudNotify < 150) return;
    lastEclipseHudNotify = now;
    const time = viewer.clock.currentTime;
    onEclipse({
      activeEvent: activeEclipse,
      progress: activeEclipse ? eclipseProgressAt(activeEclipse, time) : 0,
      playing: eclipsePlaying,
      shadow: lastEclipseShadow,
      lunar: computeLunarTelemetry(time),
    });
  };

  const updateEclipse = (time: JulianDate) => {
    if (!activeEclipse) {
      if (eclipseShadows.length > 0) eclipseShadows.removeAll();
      eclipsePathLine.show = false;
      eclipseUmbraOutline.show = false;
      lastEclipseShadow = null;
      return;
    }
    const timeSeconds = time.dayNumber * 86400 + time.secondsOfDay;
    if (Math.abs(timeSeconds - lastEclipseShadowTime) < 1) return;
    lastEclipseShadowTime = timeSeconds;

    eclipseShadows.removeAll();
    const shadow = computeEclipseShadow(time);
    lastEclipseShadow = shadow;
    if (!shadow) {
      eclipseUmbraOutline.show = false;
      emitEclipseHud();
      return;
    }
    const bandAlphas = [42, 46, 52, 62, 78];
    shadow.penumbraBands.forEach((ring, idx) => {
      eclipseShadows.add(
        makeShadowPolygon(
          ring,
          1500 + idx * 600,
          Color.fromBytes(5, 8, 16, bandAlphas[idx] ?? 50),
        ),
      );
    });
    eclipseShadows.add(
      makeShadowPolygon(
        shadow.umbraRing,
        5200,
        Color.fromBytes(2, 3, 7, 240),
      ),
    );
    eclipseUmbraOutline.positions = [...shadow.umbraRing, shadow.umbraRing[0]];
    eclipseUmbraOutline.show = true;
    emitEclipseHud();
  };

  // Antipode tunnel & true-scale footprint comparator primitives
  let activeAntipode: AntipodeResult | null = null;
  let atAntipode = false;
  let activeShape: ScaleShape | null = null;
  let shapeFollowView = true;
  let shapeCenter: { latitude: number; longitude: number } | null = null;
  const comparePolygons = scene.primitives.add(
    new PrimitiveCollection(),
  ) as PrimitiveCollection;
  const compareLines = scene.primitives.add(
    new PolylineCollection(),
  ) as PolylineCollection;
  const comparePoints = scene.primitives.add(
    new PointPrimitiveCollection(),
  ) as PointPrimitiveCollection;
  const compareLabels = scene.primitives.add(
    new LabelCollection(),
  ) as LabelCollection;

  const antipodeArcLine = compareLines.add({
    positions: [],
    width: 3,
    material: Material.fromType("PolylineGlow", {
      glowPower: 0.3,
      color: Color.fromCssColorString("#7dd3fc"),
    }),
    show: false,
  });
  const originPoint = comparePoints.add({
    position: Cartesian3.ZERO,
    pixelSize: 9,
    color: Color.fromCssColorString("#b5e8d3"),
    outlineColor: Color.fromCssColorString("#080c10"),
    outlineWidth: 2,
    show: false,
  });
  const antipodePoint = comparePoints.add({
    position: Cartesian3.ZERO,
    pixelSize: 9,
    color: Color.fromCssColorString("#7dd3fc"),
    outlineColor: Color.fromCssColorString("#080c10"),
    outlineWidth: 2,
    show: false,
  });
  const originLabel = compareLabels.add({
    text: "ORIGIN",
    position: Cartesian3.ZERO,
    font: '11px "Space Grotesk", sans-serif',
    fillColor: Color.fromCssColorString("#b5e8d3"),
    outlineColor: Color.fromCssColorString("#080c10"),
    outlineWidth: 3,
    style: LabelStyle.FILL_AND_OUTLINE,
    horizontalOrigin: HorizontalOrigin.CENTER,
    pixelOffset: new Cartesian2(0, -15),
    show: false,
  });
  const antipodeLabel = compareLabels.add({
    text: "ANTIPODE",
    position: Cartesian3.ZERO,
    font: '11px "Space Grotesk", sans-serif',
    fillColor: Color.fromCssColorString("#7dd3fc"),
    outlineColor: Color.fromCssColorString("#080c10"),
    outlineWidth: 3,
    style: LabelStyle.FILL_AND_OUTLINE,
    horizontalOrigin: HorizontalOrigin.CENTER,
    pixelOffset: new Cartesian2(0, -15),
    show: false,
  });
  const shapeOutlines = [
    compareLines.add({ positions: [], width: 3, show: false }),
    compareLines.add({ positions: [], width: 2, show: false }),
  ];

  const emitCompareHud = () => {
    onCompare?.({
      antipode: activeAntipode,
      atAntipode,
      shape: activeShape,
      followView: shapeFollowView,
      shapeCenter,
    });
  };

  const renderScaleShape = (lat: number, lon: number) => {
    comparePolygons.removeAll();
    shapeOutlines.forEach((line) => (line.show = false));
    if (!activeShape) return;
    shapeCenter = { latitude: lat, longitude: lon };
    const baseColor = Color.fromCssColorString(activeShape.color);
    const height = activeShape.id === "manhattan" ? 250 : 4000;
    activeShape.ringsKm.forEach((ringKm, idx) => {
      const projected = projectGeodesicRing(lat, lon, ringKm, height);
      if (idx === 0) {
        comparePolygons.add(
          makeShadowPolygon(
            projected.slice(0, -1),
            height,
            baseColor.withAlpha(0.16),
          ),
        );
      }
      const line = shapeOutlines[idx];
      if (line) {
        line.positions = projected;
        line.material = Material.fromType("PolylineGlow", {
          glowPower: 0.28,
          color: baseColor,
        });
        line.show = true;
      }
    });
  };

  const updateAntipodeOcclusion = () => {
    if (!activeAntipode) return;
    earthOccluder.cameraPosition =
      scene.globe.ellipsoid.transformPositionToScaledSpace(camera.positionWC);
    const origVis = earthOccluder.isPointVisible(
      scene.globe.ellipsoid.transformPositionToScaledSpace(originPoint.position),
    );
    const antiVis = earthOccluder.isPointVisible(
      scene.globe.ellipsoid.transformPositionToScaledSpace(antipodePoint.position),
    );
    originPoint.show = origVis;
    originLabel.show = origVis;
    antipodePoint.show = antiVis;
    antipodeLabel.show = antiVis;
  };

  // preUpdate also fires on idle ticks; only calculate lunar state when drawing.
  scene.preRender.addEventListener((_scene, time) => {
    moonLabel.position = moonPosition(time);
    Matrix4.fromTranslation(moonLabel.position, moonFill.modelMatrix);
    earthOccluder.cameraPosition = scene.globe.ellipsoid.transformPositionToScaledSpace(camera.positionWC);
    moonLabel.show = earthOccluder.isPointVisible(
      scene.globe.ellipsoid.transformPositionToScaledSpace(moonLabel.position),
    );
    if (nightLights) {
      nightLights.nightAlpha = nightLightsEnabled
        ? nightLightsAlpha(camera.positionCartographic.height)
        : 0;
    }
    updateSatellites(time);
    updateEclipse(time);
    updateAntipodeOcclusion();
  });
  const controller = scene.screenSpaceCameraController;
  controller.minimumZoomDistance = 100;
  controller.maximumZoomDistance = 100000000;
  controller.enableTilt = false;
  controller.enableLook = false;
  controller.inertiaSpin = 0.88;
  controller.inertiaZoom = 0.8;
  // Wheel, pinch, and buttons share our continuous zoom. Do not also let the
  // native controller apply pinch deltas. One-finger pan stays with Cesium.
  controller.zoomEventTypes = [CameraEventType.RIGHT_DRAG];
  camera.setView({
    destination: Cartesian3.fromDegrees(
      HOME.longitude,
      HOME.latitude,
      HOME.altitude,
    ),
    orientation: { heading: 0, pitch: -Math.PI / 2, roll: 0 },
  });
  scene.renderError.addEventListener(() =>
    onError(
      "The 3D renderer stopped. Please reload, or check that hardware acceleration is enabled.",
    ),
  );

  function getView(): ViewState {
    const center = camera.pickEllipsoid(
      new Cartesian2(
        scene.canvas.clientWidth / 2,
        scene.canvas.clientHeight / 2,
      ),
    );
    const position = center
      ? scene.globe.ellipsoid.cartesianToCartographic(center)
      : camera.positionCartographic;
    // Measure the middle half of the viewport on the ellipsoid, then extrapolate.
    const left = camera.pickEllipsoid(
      new Cartesian2(
        scene.canvas.clientWidth * 0.25,
        scene.canvas.clientHeight / 2,
      ),
    );
    const right = camera.pickEllipsoid(
      new Cartesian2(
        scene.canvas.clientWidth * 0.75,
        scene.canvas.clientHeight / 2,
      ),
    );
    const width =
      left && right
        ? new EllipsoidGeodesic(
            scene.globe.ellipsoid.cartesianToCartographic(left),
            scene.globe.ellipsoid.cartesianToCartographic(right),
          ).surfaceDistance * 2
        : null;
    return {
      latitude: CesiumMath.toDegrees(position.latitude),
      longitude: CesiumMath.toDegrees(position.longitude),
      altitude: camera.positionCartographic.height,
      heading: -CesiumMath.toDegrees(
        northAngle(camera, center ?? camera.positionWC),
      ),
      width,
    };
  }
  const update = () => {
    const view = getView();
    onView(view);
    if (activeShape && shapeFollowView && !cupolaMode) {
      renderScaleShape(view.latitude, view.longitude);
      scene.requestRender();
    }
  };
  camera.percentageChanged = 0.01;
  camera.changed.addEventListener(update);
  camera.moveEnd.addEventListener(update);
  window.addEventListener("resize", update);
  update();

  const smoothZoom = new SmoothZoom(
    controller.minimumZoomDistance,
    controller.maximumZoomDistance,
  );
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const stopZoom = () => {
    smoothZoom.cancel();
    update();
  };
  const applyZoom = (height: number) => {
    // Dolly on the view ray: keep the viewed point and orientation stable.
    camera.zoomIn(camera.positionCartographic.height - height);
    scene.requestRender();
  };
  // Run before Cesium decides whether to draw this frame, not in a second RAF
  // loop. Idle scenes still sleep; every active zoom step is explicitly drawn.
  scene.preUpdate.addEventListener(() => {
    const now = performance.now();
    const dt = Math.max(0, Math.min((now - lastSimTick) / 1000, 0.1));
    lastSimTick = now;

    if (timeSpeed !== 0 && !liveTime) {
      viewer.clock.currentTime = JulianDate.addSeconds(
        viewer.clock.currentTime,
        dt * timeSpeed,
        new JulianDate(),
      );
      if (eclipsePlaying && activeEclipse) {
        const start = JulianDate.fromIso8601(activeEclipse.startIso);
        const end = JulianDate.fromIso8601(activeEclipse.endIso);
        if (JulianDate.greaterThan(viewer.clock.currentTime, end)) {
          viewer.clock.currentTime = JulianDate.clone(start);
        }
      }
      if (chaseDawn) {
        const sun = subsolarPoint(viewer.clock.currentTime);
        camera.setView({
          destination: Cartesian3.fromDegrees(
            dawnLongitude(sun.longitude),
            chaseLatitude,
            chaseAltitude,
          ),
          orientation: { heading: 0, pitch: -Math.PI / 2, roll: 0 },
        });
      }
      scene.requestRender();
      emitClock();
      if (activeEclipse) emitEclipseHud();
    }

    if (satEnabled && cupolaMode) {
      scene.requestRender();
    }

    if (!smoothZoom.active) return;
    applyZoom(smoothZoom.sample(now, reducedMotion.matches));
    // Camera.changed handles telemetry just as it does for pan. Avoid doing
    // duplicate ellipsoid intersections and DOM updates on every zoom frame.
    if (!smoothZoom.active) update();
  });
  const zoom = (factor: number) => {
    if (factor === 1) return;
    camera.cancelFlight();
    smoothZoom.add(
      camera.positionCartographic.height,
      factor,
      performance.now(),
    );
    scene.requestRender();
  };
  const touchPointers = new Set<number>();
  let safariGesture = false;
  let gestureScale = 1;
  scene.canvas.addEventListener("gesturestart", (event) => {
    event.preventDefault();
    stopZoom();
    safariGesture = true;
    gestureScale = 1;
  }, { passive: false });
  scene.canvas.addEventListener("gesturechange", (event) => {
    event.preventDefault();
    const scale = (event as Event & { scale: number }).scale;
    // Touchscreen pinches already arrive through Cesium. Safari's trackpad
    // GestureEvents need their own route, without applying either stream twice.
    if (safariGesture && touchPointers.size === 0) {
      zoom(pinchZoomFactor(gestureScale, scale));
    }
    gestureScale = scale;
  }, { passive: false });
  document.addEventListener("gestureend", () => { safariGesture = false; });
  window.addEventListener("blur", () => {
    safariGesture = false;
    touchPointers.clear();
  });
  viewer.screenSpaceEventHandler.setInputAction(
    (event: ScreenSpaceEventHandler.TwoPointMotionEvent) => {
      // Cesium 1.145's runtime supplies distance despite its four-point TS
      // declaration. Both distances are quarter-pixels, so their ratio is scale.
      const { distance } = event as unknown as {
        distance: ScreenSpaceEventHandler.MotionEvent;
      };
      zoom(pinchZoomFactor(distance.startPosition.y, distance.endPosition.y));
    },
    ScreenSpaceEventType.PINCH_MOVE,
  );
  scene.canvas.addEventListener(
    "wheel",
    (event) => {
      event.preventDefault();
      if (safariGesture) return;
      zoom(
        wheelZoomFactor(
          event.deltaY,
          event.deltaMode,
          scene.canvas.clientHeight,
        ),
      );
    },
    { passive: false },
  );
  // A direct manipulation takes ownership of the camera immediately.
  scene.canvas.addEventListener("pointerdown", (event) => {
    if (event.pointerType === "touch") touchPointers.add(event.pointerId);
    stopZoom();
    stopChaseDawn();
    if (cupolaMode) exitCupola(true);
    // A compass reset suppresses the old gesture's inertia, not the next one.
    controller.inertiaSpin = 0.88;
    controller.inertiaZoom = 0.8;
  });
  for (const type of ["pointerup", "pointercancel"] as const) {
    scene.canvas.addEventListener(type, (event) => touchPointers.delete(event.pointerId));
  }

  let satellite: ImageryLayer | undefined;
  let nasa: ImageryLayer | undefined;
  const base = await TileMapServiceImageryProvider.fromUrl(
    buildModuleUrl("Assets/Textures/NaturalEarthII"),
  );
  viewer.imageryLayers.addImageryProvider(base);
  try {
    const imagery = await ArcGisMapServerImageryProvider.fromUrl(
      "https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer",
      {
        enablePickFeatures: false,
        maximumLevel: 19,
        credit: new Credit(
          "Imagery © Esri, Vantor, Earthstar Geographics",
          true,
        ),
      },
    );
    satellite = viewer.imageryLayers.addImageryProvider(imagery);
    imagery.errorEvent.addEventListener(() =>
      onError(
        "Some satellite tiles are unavailable. Existing imagery stays visible; try NASA in Layers.",
      ),
    );
  } catch {
    onError(
      "Satellite imagery is unavailable. Showing the offline world map; try NASA in Layers.",
    );
  }
  try {
    const blackMarble = createBlackMarbleProvider();
    nightLights = viewer.imageryLayers.addImageryProvider(blackMarble);
    nightLights.dayAlpha = 0.0;
    nightLights.nightAlpha = nightLightsAlpha(camera.positionCartographic.height);
    nightLights.brightness = 3.2;
    nightLights.contrast = 1.12;
    nightLights.show = nightLightsEnabled;
  } catch {
    nightLightsEnabled = false;
  }
  scene.requestRender();

  const fly = (
    latitude: number,
    longitude: number,
    altitude: number,
    duration = 2.3,
  ) => {
    stopZoom();
    stopChaseDawn();
    exitCupola(false);
    camera.cancelFlight();
    camera.flyTo({
      destination: Cartesian3.fromDegrees(
        longitude,
        latitude,
        CesiumMath.clamp(altitude, 100, 100000000),
      ),
      orientation: { heading: 0, pitch: -Math.PI / 2, roll: 0 },
      duration: matchMedia("(prefers-reduced-motion: reduce)").matches
        ? 0
        : duration,
    });
  };

  const setTime = (time: JulianDate | null) => {
    if (time === null) {
      liveTime = true;
      timeSpeed = 0;
      chaseDawn = false;
      eclipsePlaying = false;
      viewer.clock.clockStep = ClockStep.SYSTEM_CLOCK;
      viewer.clock.currentTime = JulianDate.now();
    } else {
      liveTime = false;
      viewer.clock.clockStep = ClockStep.TICK_DEPENDENT;
      viewer.clock.shouldAnimate = false;
      viewer.clock.currentTime = JulianDate.clone(time);
      lastSimTick = performance.now();
    }
    scene.requestRender();
    emitClock(true);
    emitEclipseHud(true);
  };

  const setTimeSpeed = (secondsPerRealSecond: number) => {
    timeSpeed = secondsPerRealSecond;
    if (timeSpeed !== 0 && liveTime) {
      liveTime = false;
      viewer.clock.clockStep = ClockStep.TICK_DEPENDENT;
      viewer.clock.shouldAnimate = false;
    }
    lastSimTick = performance.now();
    scene.requestRender();
    emitClock(true);
  };

  const setNightLights = (enabled: boolean) => {
    nightLightsEnabled = enabled;
    if (nightLights) {
      nightLights.show = enabled && (!activeSpectral || spectralSplitMode);
      nightLights.nightAlpha = enabled
        ? nightLightsAlpha(camera.positionCartographic.height)
        : 0;
    }
    scene.requestRender();
    emitClock(true);
  };

  const setChaseDawn = (enabled: boolean) => {
    if (!enabled) {
      stopChaseDawn();
      return;
    }
    stopZoom();
    camera.cancelFlight();
    if (liveTime) {
      liveTime = false;
      viewer.clock.clockStep = ClockStep.TICK_DEPENDENT;
      viewer.clock.shouldAnimate = false;
    }
    if (timeSpeed === 0) timeSpeed = 3600;
    const view = getView();
    chaseLatitude = CesiumMath.clamp(view.latitude, -45, 45);
    chaseAltitude = CesiumMath.clamp(view.altitude, 10_000_000, 22_000_000);
    chaseDawn = true;
    lastSimTick = performance.now();
    const sun = subsolarPoint(viewer.clock.currentTime);
    camera.setView({
      destination: Cartesian3.fromDegrees(
        dawnLongitude(sun.longitude),
        chaseLatitude,
        chaseAltitude,
      ),
      orientation: { heading: 0, pitch: -Math.PI / 2, roll: 0 },
    });
    scene.requestRender();
    emitClock(true);
  };

  const ensureLiveElements = () => {
    if (satElementsFetched) return;
    satElementsFetched = true;
    void Promise.all(
      CRAFTS.map(async (craft) => {
        const latest = await fetchLiveElements(craft);
        if (latest !== craft.fallback) {
          craftElements.set(craft.id, latest);
          satLiveElements = true;
          lastTrackEpochSeconds = -Infinity;
        }
      }),
    ).then(() => {
      if (satEnabled) {
        scene.requestRender();
        emitSatHud(true);
      }
    });
  };

  const syncSatTimer = () => {
    if (satEnabled && !satTickTimer) {
      satTickTimer = setInterval(() => {
        if (satEnabled && !cupolaMode && timeSpeed === 0) {
          scene.requestRender();
        }
      }, 300);
    } else if (!satEnabled && satTickTimer) {
      clearInterval(satTickTimer);
      satTickTimer = null;
    }
  };

  const flyToSatellite = (craftId = satCraftId) => {
    satCraftId = craftId;
    satEnabled = true;
    ensureLiveElements();
    syncSatTimer();
    exitCupola(false);
    const state = propagateOrbit(
      craftElements.get(satCraftId)!,
      viewer.clock.currentTime,
    );
    lastSatTelemetry = state;
    lastTrackEpochSeconds = -Infinity;
    fly(state.latitude, state.longitude, 11_500_000, 1.8);
    scene.requestRender();
    emitSatHud(true);
  };

  const setSatellitesEnabled = (enabled: boolean) => {
    satEnabled = enabled;
    if (!enabled) {
      exitCupola(false);
    } else {
      ensureLiveElements();
      lastTrackEpochSeconds = -Infinity;
    }
    syncSatTimer();
    scene.requestRender();
    emitSatHud(true);
  };

  const selectSatellite = (craftId: string) => {
    if (!craftElements.has(craftId)) return;
    satCraftId = craftId;
    satEnabled = true;
    ensureLiveElements();
    syncSatTimer();
    lastTrackEpochSeconds = -Infinity;
    if (!cupolaMode) {
      const state = propagateOrbit(
        craftElements.get(satCraftId)!,
        viewer.clock.currentTime,
      );
      lastSatTelemetry = state;
      fly(state.latitude, state.longitude, 11_500_000, 1.6);
    }
    scene.requestRender();
    emitSatHud(true);
  };

  const setCupolaMode = (enabled: boolean) => {
    if (!enabled) {
      exitCupola(true);
      return;
    }
    stopZoom();
    stopChaseDawn();
    camera.cancelFlight();
    satEnabled = true;
    ensureLiveElements();
    syncSatTimer();
    cupolaMode = true;
    scene.globe.showGroundAtmosphere = true;
    scene.requestRender();
    emitSatHud(true);
  };

  const selectEclipse = (eventId: string) => {
    const event = ECLIPSE_EVENTS.find((e) => e.id === eventId);
    if (!event) return;
    stopZoom();
    stopChaseDawn();
    exitCupola(false);
    activeEclipse = event;
    eclipsePlaying = false;
    lastEclipseShadowTime = -Infinity;
    eclipsePathLine.positions = sampleEclipsePath(event, 120);
    eclipsePathLine.show = true;
    const peak = JulianDate.fromIso8601(event.peakIso);
    setTime(peak);
    const shadow = computeEclipseShadow(peak);
    lastEclipseShadow = shadow;
    if (shadow) {
      fly(shadow.latitude, shadow.longitude, 11_500_000, 1.8);
    }
    scene.requestRender();
    emitEclipseHud(true);
  };

  const setEclipseProgress = (fraction: number) => {
    if (!activeEclipse) return;
    eclipsePlaying = false;
    timeSpeed = 0;
    const start = JulianDate.fromIso8601(activeEclipse.startIso);
    const end = JulianDate.fromIso8601(activeEclipse.endIso);
    const span = JulianDate.secondsDifference(end, start);
    const t = JulianDate.addSeconds(
      start,
      CesiumMath.clamp(fraction, 0, 1) * span,
      new JulianDate(),
    );
    lastEclipseShadowTime = -Infinity;
    setTime(t);
  };

  const setEclipsePlaying = (play: boolean) => {
    if (!activeEclipse) return;
    eclipsePlaying = play;
    if (play) {
      setTimeSpeed(480); // 8 eclipse minutes per real second
    } else {
      setTimeSpeed(0);
    }
    emitEclipseHud(true);
  };

  const clearEclipse = () => {
    activeEclipse = null;
    eclipsePlaying = false;
    lastEclipseShadow = null;
    lastEclipseShadowTime = -Infinity;
    eclipseShadows.removeAll();
    eclipsePathLine.show = false;
    eclipseUmbraOutline.show = false;
    setTime(null);
    emitEclipseHud(true);
  };

  const focusMoon = () => {
    stopZoom();
    stopChaseDawn();
    exitCupola(false);
    camera.cancelFlight();
    const time = viewer.clock.currentTime;
    const moonPos = moonPosition(time);
    const moonDir = Cartesian3.normalize(moonPos, new Cartesian3());
    const ref =
      Math.abs(moonDir.z) < 0.9 ? Cartesian3.UNIT_Z : Cartesian3.UNIT_X;
    const side = Cartesian3.normalize(
      Cartesian3.cross(moonDir, ref, new Cartesian3()),
      new Cartesian3(),
    );
    const up = Cartesian3.normalize(
      Cartesian3.cross(side, moonDir, new Cartesian3()),
      new Cartesian3(),
    );
    // Offset beside Earth so Earth's curved limb frames the real phased Moon ahead.
    const camPos = Cartesian3.add(
      Cartesian3.multiplyByScalar(moonDir, -24_000_000, new Cartesian3()),
      Cartesian3.multiplyByScalar(side, 9_200_000, new Cartesian3()),
      new Cartesian3(),
    );
    const lookDir = Cartesian3.normalize(
      Cartesian3.subtract(moonPos, camPos, new Cartesian3()),
      new Cartesian3(),
    );
    camera.flyTo({
      destination: camPos,
      orientation: { direction: lookDir, up },
      duration: matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 1.8,
    });
    scene.requestRender();
    emitEclipseHud(true);
  };

  const digAntipode = () => {
    const view = getView();
    activeAntipode = computeAntipode(view.latitude, view.longitude);
    atAntipode = true;
    const origPos = Cartesian3.fromDegrees(
      activeAntipode.origin.longitude,
      activeAntipode.origin.latitude,
      8000,
    );
    const antiPos = Cartesian3.fromDegrees(
      activeAntipode.antipode.longitude,
      activeAntipode.antipode.latitude,
      8000,
    );
    originPoint.position = origPos;
    originLabel.position = origPos;
    antipodePoint.position = antiPos;
    antipodeLabel.position = antiPos;
    antipodeArcLine.positions = sampleAntipodeArc(
      activeAntipode.origin,
      activeAntipode.antipode,
    );
    antipodeArcLine.show = true;
    const targetAlt = CesiumMath.clamp(view.altitude, 500_000, 14_000_000);
    fly(
      activeAntipode.antipode.latitude,
      activeAntipode.antipode.longitude,
      targetAlt,
      2.4,
    );
    scene.requestRender();
    emitCompareHud();
  };

  const flipAntipode = () => {
    if (!activeAntipode) {
      digAntipode();
      return;
    }
    atAntipode = !atAntipode;
    const target = atAntipode ? activeAntipode.antipode : activeAntipode.origin;
    const view = getView();
    const targetAlt = CesiumMath.clamp(view.altitude, 500_000, 14_000_000);
    fly(target.latitude, target.longitude, targetAlt, 2.2);
    scene.requestRender();
    emitCompareHud();
  };

  const clearAntipode = () => {
    activeAntipode = null;
    atAntipode = false;
    antipodeArcLine.show = false;
    originPoint.show = false;
    originLabel.show = false;
    antipodePoint.show = false;
    antipodeLabel.show = false;
    scene.requestRender();
    emitCompareHud();
  };

  const setScaleShape = (shapeId: string | null) => {
    if (!shapeId) {
      activeShape = null;
      shapeCenter = null;
      comparePolygons.removeAll();
      shapeOutlines.forEach((line) => (line.show = false));
      scene.requestRender();
      emitCompareHud();
      return;
    }
    const shape = SCALE_SHAPES.find((s) => s.id === shapeId);
    if (!shape) return;
    activeShape = shape;
    const view = getView();
    renderScaleShape(view.latitude, view.longitude);
    if (
      view.altitude > shape.idealAltitudeM * 2.5 ||
      view.altitude < shape.idealAltitudeM * 0.3
    ) {
      fly(view.latitude, view.longitude, shape.idealAltitudeM, 1.5);
    }
    scene.requestRender();
    emitCompareHud();
  };

  const setScaleFollow = (follow: boolean) => {
    shapeFollowView = follow;
    if (follow && activeShape) {
      const view = getView();
      renderScaleShape(view.latitude, view.longitude);
      scene.requestRender();
    }
    emitCompareHud();
  };

  let spectralLayer: ImageryLayer | undefined;
  let activeSpectral: SpectralLayerDef | null = null;
  const spectralDates = recentGibsDates(new Date(), 7, 3);
  let spectralDateIndex = spectralDates.length - 1;
  let spectralSplitMode = true;
  let spectralSplitPosition = 0.5;

  const emitSpectralHud = () => {
    onSpectral?.({
      layer: activeSpectral,
      dates: spectralDates,
      dateIndex: spectralDateIndex,
      splitMode: spectralSplitMode,
      splitPosition: spectralSplitPosition,
    });
  };

  const syncSpectralLayer = () => {
    if (spectralLayer) {
      viewer.imageryLayers.remove(spectralLayer, true);
      spectralLayer = undefined;
    }
    if (!activeSpectral) {
      if (nightLights) {
        nightLights.splitDirection = SplitDirection.NONE;
        nightLights.show = nightLightsEnabled;
      }
      scene.requestRender();
      emitSpectralHud();
      return;
    }
    const isoDate = spectralDates[spectralDateIndex];
    const provider = createSpectralProvider(activeSpectral, isoDate);
    provider.errorEvent.addEventListener(() =>
      onError(
        `Some ${activeSpectral?.name ?? "NASA"} tiles are unavailable for ${isoDate}. Try another day.`,
      ),
    );
    spectralLayer = viewer.imageryLayers.addImageryProvider(provider);
    spectralLayer.alpha = activeSpectral.format === "png" ? 0.92 : 1.0;
    spectralLayer.splitDirection = spectralSplitMode
      ? SplitDirection.RIGHT
      : SplitDirection.NONE;
    scene.splitPosition = spectralSplitPosition;
    if (nightLights) {
      nightLights.splitDirection = spectralSplitMode
        ? SplitDirection.LEFT
        : SplitDirection.NONE;
      nightLights.show = nightLightsEnabled && spectralSplitMode;
    }
    scene.requestRender();
    emitSpectralHud();
  };

  const setSpectralLayer = (layerId: string | null) => {
    if (!layerId) {
      activeSpectral = null;
      syncSpectralLayer();
      return;
    }
    const found = SPECTRAL_LAYERS.find((l) => l.id === layerId);
    if (!found) return;
    activeSpectral = found;
    syncSpectralLayer();
  };

  const setSpectralDateIndex = (index: number) => {
    const clamped = Math.max(0, Math.min(spectralDates.length - 1, index));
    if (clamped === spectralDateIndex) return;
    spectralDateIndex = clamped;
    if (activeSpectral) syncSpectralLayer();
    else emitSpectralHud();
  };

  const setSpectralSplitMode = (split: boolean) => {
    spectralSplitMode = split;
    if (spectralLayer) {
      spectralLayer.splitDirection = split
        ? SplitDirection.RIGHT
        : SplitDirection.NONE;
    }
    if (nightLights) {
      nightLights.splitDirection =
        activeSpectral && split ? SplitDirection.LEFT : SplitDirection.NONE;
      nightLights.show = nightLightsEnabled && (!activeSpectral || split);
    }
    scene.requestRender();
    emitSpectralHud();
  };

  const setSpectralSplitPosition = (pos: number) => {
    spectralSplitPosition = CesiumMath.clamp(pos, 0.12, 0.88);
    scene.splitPosition = spectralSplitPosition;
    scene.requestRender();
    emitSpectralHud();
  };

  emitClock(true);
  emitSatHud(true);
  emitEclipseHud(true);
  emitCompareHud();
  emitSpectralHud();

  return {
    viewer,
    getView,
    fly,
    home: () => fly(HOME.latitude, HOME.longitude, HOME.altitude),
    zoom,
    north: () => {
      stopZoom();
      stopChaseDawn();
      exitCupola(false);
      camera.cancelFlight();
      controller.inertiaSpin = 0;
      controller.inertiaZoom = 0;
      const center = camera.pickEllipsoid(
        new Cartesian2(scene.canvas.clientWidth / 2, scene.canvas.clientHeight / 2),
      );
      // Twist only: a flight would relocate the camera, change pitch, and shift
      // the viewed location. This preserves position, center ray, and zoom.
      camera.twistRight(northAngle(camera, center ?? camera.positionWC));
      scene.requestRender();
      update();
    },
    closeup: () => {
      const v = getView();
      const frustum = camera.frustum as PerspectiveFrustum;
      // Horizontal field of view determines the altitude for a 1 km-wide nadir view.
      const altitude =
        1000 / (2 * Math.tan(frustum.fovy! / 2) * frustum.aspectRatio!);
      fly(v.latitude, v.longitude, altitude);
    },
    setLayer: (layer: "satellite" | "nasa") => {
      if (layer === "satellite" && !satellite) {
        onError("Satellite service could not connect. Reload to retry.");
        return false;
      }
      if (layer === "nasa" && !nasa) {
        const imagery = new UrlTemplateImageryProvider({
          url: "https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/BlueMarble_ShadedRelief_Bathymetry/default/2004-01-01/GoogleMapsCompatible_Level8/{z}/{y}/{x}.jpeg",
          tilingScheme: new WebMercatorTilingScheme(),
          maximumLevel: 8,
          credit: new Credit(
            'NASA GIBS / ESDIS · Blue Marble · <a href="https://www.earthdata.nasa.gov/engage/open-data-services-software/earthdata-developer-portal/gibs-api" target="_blank" rel="noopener noreferrer">Data attribution</a>',
            true,
          ),
        });
        imagery.errorEvent.addEventListener(() =>
          onError(
            "NASA imagery is unavailable in this area. Try Satellite in Layers.",
          ),
        );
        nasa = viewer.imageryLayers.addImageryProvider(imagery);
        if (nightLights) viewer.imageryLayers.raiseToTop(nightLights);
        if (spectralLayer) viewer.imageryLayers.raiseToTop(spectralLayer);
      }
      if (satellite) satellite.show = layer === "satellite";
      if (nasa) nasa.show = layer === "nasa";
      scene.requestRender();
      return true;
    },
    getTime: () => JulianDate.clone(viewer.clock.currentTime),
    setTime,
    setTimeSpeed,
    setNightLights,
    setChaseDawn,
    getClockState: (): ClockState => ({
      time: JulianDate.clone(viewer.clock.currentTime),
      live: liveTime,
      speed: timeSpeed,
      chaseDawn,
      nightLights: nightLightsEnabled,
    }),
    setSatellitesEnabled,
    selectSatellite,
    setCupolaMode,
    flyToSatellite,
    getSatelliteState: (): SatelliteHudState => ({
      enabled: satEnabled,
      craftId: satCraftId,
      cupola: cupolaMode,
      liveElements: satLiveElements,
      telemetry: lastSatTelemetry,
    }),
    selectEclipse,
    setEclipseProgress,
    setEclipsePlaying,
    clearEclipse,
    focusMoon,
    getEclipseState: (): EclipseHudState => ({
      activeEvent: activeEclipse,
      progress: activeEclipse
        ? eclipseProgressAt(activeEclipse, viewer.clock.currentTime)
        : 0,
      playing: eclipsePlaying,
      shadow: lastEclipseShadow,
      lunar: computeLunarTelemetry(viewer.clock.currentTime),
    }),
    digAntipode,
    flipAntipode,
    clearAntipode,
    setScaleShape,
    setScaleFollow,
    getCompareState: (): CompareHudState => ({
      antipode: activeAntipode,
      atAntipode,
      shape: activeShape,
      followView: shapeFollowView,
      shapeCenter,
    }),
    setSpectralLayer,
    setSpectralDateIndex,
    setSpectralSplitMode,
    setSpectralSplitPosition,
    getSpectralState: (): SpectralHudState => ({
      layer: activeSpectral,
      dates: spectralDates,
      dateIndex: spectralDateIndex,
      splitMode: spectralSplitMode,
      splitPosition: spectralSplitPosition,
    }),
  };
}

export type Globe = Awaited<ReturnType<typeof createGlobe>>;
