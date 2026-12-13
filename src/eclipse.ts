// SPDX-FileCopyrightText: 2026 Matt Curfman, Spunky Tensor LLC
// SPDX-License-Identifier: Apache-2.0

import {
  Cartesian3,
  Ellipsoid,
  IntersectionTests,
  JulianDate,
  Math as CesiumMath,
  Matrix3,
  Ray,
  Simon1994PlanetaryPositions,
  Transforms,
} from "cesium";
import { moonPosition } from "./moon";

const SUN_RADIUS_M = 696_340_000;
const MOON_RADIUS_M = 1_737_400;

export interface EclipseEvent {
  id: string;
  name: string;
  region: string;
  dateLabel: string;
  startIso: string;
  peakIso: string;
  endIso: string;
  maxDuration: string;
}

export const ECLIPSE_EVENTS: EclipseEvent[] = [
  {
    id: "2026-aug-12",
    name: "Atlantic & Spain",
    region: "Greenland, Iceland & Iberia",
    dateLabel: "Aug 12, 2026",
    startIso: "2026-08-12T16:58:00Z",
    peakIso: "2026-08-12T17:47:00Z",
    endIso: "2026-08-12T18:36:00Z",
    maxDuration: "2m 18s",
  },
  {
    id: "2027-aug-02",
    name: "Sahara & Luxor",
    region: "Spain, North Africa & Arabia",
    dateLabel: "Aug 2, 2027",
    startIso: "2027-08-02T08:25:00Z",
    peakIso: "2027-08-02T10:07:00Z",
    endIso: "2027-08-02T11:48:00Z",
    maxDuration: "6m 22s",
  },
  {
    id: "2024-apr-08",
    name: "North America",
    region: "Mexico, United States & Canada",
    dateLabel: "Apr 8, 2024",
    startIso: "2024-04-08T16:40:00Z",
    peakIso: "2024-04-08T18:18:00Z",
    endIso: "2024-04-08T19:54:00Z",
    maxDuration: "4m 28s",
  },
  {
    id: "2028-jul-22",
    name: "Sydney & Outback",
    region: "Australia & New Zealand",
    dateLabel: "Jul 22, 2028",
    startIso: "2028-07-22T01:25:00Z",
    peakIso: "2028-07-22T02:56:00Z",
    endIso: "2028-07-22T04:26:00Z",
    maxDuration: "5m 10s",
  },
];

export interface EclipseShadow {
  center: Cartesian3;
  latitude: number;
  longitude: number;
  umbraRadiusKm: number;
  penumbraRadiusKm: number;
  total: boolean;
  umbraRing: Cartesian3[];
  penumbraBands: Cartesian3[][];
  penumbraRing: Cartesian3[];
}

export interface LunarTelemetry {
  distanceKm: number;
  illuminationPct: number;
  phaseName: string;
  elongationDeg: number;
  moonLatitude: number;
  moonLongitude: number;
}

export function sunPositionFixed(time: JulianDate): Cartesian3 {
  const rotation =
    Transforms.computeIcrfToFixedMatrix(time) ??
    Transforms.computeTemeToPseudoFixedMatrix(time);
  const sunInertial =
    Simon1994PlanetaryPositions.computeSunPositionInEarthInertialFrame(
      time,
      new Cartesian3(),
    );
  return Matrix3.multiplyByVector(rotation, sunInertial, new Cartesian3());
}

/** Project a circular cross-section perpendicular to the shadow axis onto WGS84. */
function projectConeRing(
  centerSurface: Cartesian3,
  axisDir: Cartesian3,
  radiusMeters: number,
  heightMeters: number,
  segments = 56,
): Cartesian3[] {
  const ref =
    Math.abs(axisDir.z) < 0.9 ? Cartesian3.UNIT_Z : Cartesian3.UNIT_X;
  const u = Cartesian3.normalize(
    Cartesian3.cross(axisDir, ref, new Cartesian3()),
    new Cartesian3(),
  );
  const v = Cartesian3.normalize(
    Cartesian3.cross(axisDir, u, new Cartesian3()),
    new Cartesian3(),
  );

  // Start rays well upstream along -axisDir so every ray intersects Earth's sunlit side.
  const backOffset = Cartesian3.multiplyByScalar(
    axisDir,
    -20_000_000,
    new Cartesian3(),
  );
  const baseOrigin = Cartesian3.add(centerSurface, backOffset, new Cartesian3());

  const ring: Cartesian3[] = [];
  for (let i = 0; i < segments; i++) {
    const angle = (i / segments) * CesiumMath.TWO_PI;
    const radial = Cartesian3.add(
      Cartesian3.multiplyByScalar(u, Math.cos(angle) * radiusMeters, new Cartesian3()),
      Cartesian3.multiplyByScalar(v, Math.sin(angle) * radiusMeters, new Cartesian3()),
      new Cartesian3(),
    );
    const origin = Cartesian3.add(baseOrigin, radial, new Cartesian3());
    const hit = IntersectionTests.rayEllipsoid(
      new Ray(origin, axisDir),
      Ellipsoid.WGS84,
    );
    let surfacePoint: Cartesian3;
    if (hit && hit.start > 0) {
      surfacePoint = Cartesian3.add(
        origin,
        Cartesian3.multiplyByScalar(axisDir, hit.start, new Cartesian3()),
        new Cartesian3(),
      );
    } else {
      // Limb-grazing penumbra edge: project onto ellipsoid closest to tangent point.
      const tangent = Cartesian3.add(centerSurface, radial, new Cartesian3());
      surfacePoint = Ellipsoid.WGS84.scaleToGeodeticSurface(
        tangent,
        new Cartesian3(),
      );
    }
    const carto = Ellipsoid.WGS84.cartesianToCartographic(surfacePoint);
    ring.push(
      Cartesian3.fromRadians(carto.longitude, carto.latitude, heightMeters),
    );
  }
  return ring;
}

/** Intersect the Moon's solar shadow cones with WGS84 at `time`. */
export function computeEclipseShadow(time: JulianDate): EclipseShadow | null {
  const sunPos = sunPositionFixed(time);
  const moonPos = moonPosition(time);
  const sunToMoon = Cartesian3.subtract(moonPos, sunPos, new Cartesian3());
  const sunMoonDist = Cartesian3.magnitude(sunToMoon);
  const axisDir = Cartesian3.normalize(sunToMoon, new Cartesian3());

  const hit = IntersectionTests.rayEllipsoid(
    new Ray(moonPos, axisDir),
    Ellipsoid.WGS84,
  );
  if (!hit || hit.start <= 0) return null;

  const t = hit.start;
  const center = Cartesian3.add(
    moonPos,
    Cartesian3.multiplyByScalar(axisDir, t, new Cartesian3()),
    new Cartesian3(),
  );
  const carto = Ellipsoid.WGS84.cartesianToCartographic(center);

  // Exact conical geometry of lunar umbra and penumbra at surface distance t.
  const tanUmbra = (SUN_RADIUS_M - MOON_RADIUS_M) / sunMoonDist;
  const tanPenumbra = (SUN_RADIUS_M + MOON_RADIUS_M) / sunMoonDist;
  const signedUmbraM = MOON_RADIUS_M - t * tanUmbra;
  const total = signedUmbraM > 0;
  const umbraRadiusM = Math.max(Math.abs(signedUmbraM), 45_000);
  const penumbraRadiusM = MOON_RADIUS_M + t * tanPenumbra;

  const bandFractions = [1.0, 0.78, 0.56, 0.36, 0.19];
  const penumbraBands = bandFractions.map((frac, idx) =>
    projectConeRing(
      center,
      axisDir,
      penumbraRadiusM * frac,
      1500 + idx * 600,
      idx === 0 ? 64 : 52,
    ),
  );

  return {
    center,
    latitude: CesiumMath.toDegrees(carto.latitude),
    longitude: CesiumMath.toDegrees(carto.longitude),
    umbraRadiusKm: Math.abs(signedUmbraM) / 1000,
    penumbraRadiusKm: penumbraRadiusM / 1000,
    total,
    umbraRing: projectConeRing(center, axisDir, umbraRadiusM, 5200, 48),
    penumbraBands,
    penumbraRing: penumbraBands[0],
  };
}

/** Trace the central eclipse totality path across Earth's surface. */
export function sampleEclipsePath(
  event: EclipseEvent,
  stepSeconds = 120,
): Cartesian3[] {
  const start = JulianDate.fromIso8601(event.startIso);
  const end = JulianDate.fromIso8601(event.endIso);
  const totalSeconds = JulianDate.secondsDifference(end, start);
  const path: Cartesian3[] = [];
  for (let s = 0; s <= totalSeconds; s += stepSeconds) {
    const t = JulianDate.addSeconds(start, s, new JulianDate());
    const shadow = computeEclipseShadow(t);
    if (shadow) {
      path.push(
        Cartesian3.fromDegrees(shadow.longitude, shadow.latitude, 6500),
      );
    }
  }
  return path;
}

/** Compute Earth-Moon distance, solar illumination phase, and sub-lunar coordinates. */
export function computeLunarTelemetry(time: JulianDate): LunarTelemetry {
  const sunPos = sunPositionFixed(time);
  const moonPos = moonPosition(time);
  const distanceKm = Cartesian3.magnitude(moonPos) / 1000;

  // Phase angle at the Moon between Earth and Sun vectors.
  const moonToEarth = Cartesian3.normalize(
    Cartesian3.negate(moonPos, new Cartesian3()),
    new Cartesian3(),
  );
  const moonToSun = Cartesian3.normalize(
    Cartesian3.subtract(sunPos, moonPos, new Cartesian3()),
    new Cartesian3(),
  );
  const cosPhase = CesiumMath.clamp(
    Cartesian3.dot(moonToEarth, moonToSun),
    -1,
    1,
  );
  const illuminationPct = ((1 + cosPhase) / 2) * 100;

  // Elongation angle at Earth between Sun and Moon.
  const earthToSun = Cartesian3.normalize(sunPos, new Cartesian3());
  const earthToMoon = Cartesian3.normalize(moonPos, new Cartesian3());
  const elongationDeg = CesiumMath.toDegrees(
    Math.acos(CesiumMath.clamp(Cartesian3.dot(earthToSun, earthToMoon), -1, 1)),
  );

  // Determine waxing vs waning from sign of (earthToSun x earthToMoon) · North.
  const cross = Cartesian3.cross(earthToSun, earthToMoon, new Cartesian3());
  const waxing = cross.z >= 0;

  let phaseName: string;
  if (illuminationPct < 2) phaseName = "New Moon";
  else if (illuminationPct > 98) phaseName = "Full Moon";
  else if (Math.abs(illuminationPct - 50) < 4) {
    phaseName = waxing ? "First Quarter" : "Last Quarter";
  } else if (illuminationPct < 50) {
    phaseName = waxing ? "Waxing Crescent" : "Waning Crescent";
  } else {
    phaseName = waxing ? "Waxing Gibbous" : "Waning Gibbous";
  }

  const subLunar = Ellipsoid.WGS84.cartesianToCartographic(
    Ellipsoid.WGS84.scaleToGeodeticSurface(moonPos, new Cartesian3()),
  );

  return {
    distanceKm,
    illuminationPct,
    phaseName,
    elongationDeg,
    moonLatitude: CesiumMath.toDegrees(subLunar.latitude),
    moonLongitude: CesiumMath.toDegrees(subLunar.longitude),
  };
}
