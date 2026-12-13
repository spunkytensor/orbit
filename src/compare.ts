// SPDX-FileCopyrightText: 2026 Matt Curfman, Spunky Tensor LLC
// SPDX-License-Identifier: Apache-2.0

import {
  Cartesian3,
  Ellipsoid,
  EllipsoidGeodesic,
  Math as CesiumMath,
} from "cesium";
import { wrapLongitude } from "./sunlight";

const WGS84_A = Ellipsoid.WGS84.maximumRadius;
const WGS84_E2 = 0.00669437999014;

export interface GeoPoint {
  latitude: number;
  longitude: number;
}

export interface AntipodeResult {
  origin: GeoPoint;
  antipode: GeoPoint;
  chordKm: number;
  surfaceKm: number;
  gravityFallMinutes: number;
}

export interface ScaleShape {
  id: string;
  name: string;
  subtitle: string;
  spanLabel: string;
  areaLabel: string;
  idealAltitudeM: number;
  color: string;
  /** Offset polygon rings in local (eastKm, northKm) tangent coordinates. */
  ringsKm: [number, number][][];
}

function circleRingKm(radiusKm: number, segments = 72): [number, number][] {
  const pts: [number, number][] = [];
  for (let i = 0; i <= segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    pts.push([Math.cos(a) * radiusKm, Math.sin(a) * radiusKm]);
  }
  return pts;
}

/** Curated true-scale outlines for distortion-free WGS84 size comparisons. */
export const SCALE_SHAPES: ScaleShape[] = [
  {
    id: "moon",
    name: "The Moon",
    subtitle: "Full lunar diameter on Earth",
    spanLabel: "3,475 km wide",
    areaLabel: "9.48M km² disk",
    idealAltitudeM: 12_000_000,
    color: "#b5e8d3",
    ringsKm: [circleRingKm(1737.4, 84)],
  },
  {
    id: "olympus-mons",
    name: "Olympus Mons",
    subtitle: "Mars shield volcano & 80 km caldera",
    spanLabel: "600 km wide",
    areaLabel: "283,000 km²",
    idealAltitudeM: 2_600_000,
    color: "#f59e6c",
    ringsKm: [circleRingKm(300, 72), circleRingKm(40, 40)],
  },
  {
    id: "grand-canyon",
    name: "Grand Canyon",
    subtitle: "446 km Colorado River corridor",
    spanLabel: "446 × 29 km",
    areaLabel: "4,926 km²",
    idealAltitudeM: 1_500_000,
    color: "#f5c878",
    ringsKm: [
      [
        [-223, -10],
        [-145, -18],
        [-50, -14],
        [45, -20],
        [140, -12],
        [223, -4],
        [218, 12],
        [135, 16],
        [40, 12],
        [-55, 18],
        [-150, 12],
        [-220, 6],
        [-223, -10],
      ],
    ],
  },
  {
    id: "manhattan",
    name: "Manhattan Island",
    subtitle: "Battery Park to Inwood at 1:1 scale",
    spanLabel: "21.5 × 3.7 km",
    areaLabel: "59.1 km²",
    idealAltitudeM: 65_000,
    color: "#7dd3fc",
    ringsKm: [
      [
        [-1.3, -10.8],
        [0.4, -10.5],
        [1.5, -7.8],
        [1.8, -3.5],
        [1.9, 1.5],
        [1.7, 6.2],
        [1.0, 10.7],
        [-0.3, 10.5],
        [-1.3, 6.8],
        [-1.8, 1.8],
        [-1.9, -4.0],
        [-1.6, -8.5],
        [-1.3, -10.8],
      ],
    ],
  },
];

/** Exact antipode and straight-through Earth chord / geodesic surface distance. */
export function computeAntipode(
  latitude: number,
  longitude: number,
): AntipodeResult {
  const origin: GeoPoint = { latitude, longitude };
  const antipode: GeoPoint = {
    latitude: -latitude,
    longitude: wrapLongitude(longitude + 180),
  };
  const p1 = Cartesian3.fromDegrees(origin.longitude, origin.latitude, 0);
  const p2 = Cartesian3.fromDegrees(antipode.longitude, antipode.latitude, 0);
  const chordKm = Cartesian3.distance(p1, p2) / 1000;

  // Geodesic midpoint avoids antipodal singularity in Vincenty iteration.
  const mid = Cartesian3.fromDegrees(
    wrapLongitude(origin.longitude + 90),
    0,
    0,
  );
  const half1 = new EllipsoidGeodesic(
    Ellipsoid.WGS84.cartesianToCartographic(p1),
    Ellipsoid.WGS84.cartesianToCartographic(mid),
  ).surfaceDistance;
  const half2 = new EllipsoidGeodesic(
    Ellipsoid.WGS84.cartesianToCartographic(mid),
    Ellipsoid.WGS84.cartesianToCartographic(p2),
  ).surfaceDistance;

  return {
    origin,
    antipode,
    chordKm,
    surfaceKm: (half1 + half2) / 1000,
    gravityFallMinutes: 38.2,
  };
}

/** Sample a raised great-circle arc connecting origin and antipode via an orthogonal meridian. */
export function sampleAntipodeArc(
  origin: GeoPoint,
  antipode: GeoPoint,
  segments = 96,
): Cartesian3[] {
  const p1 = Cartesian3.normalize(
    Cartesian3.fromDegrees(origin.longitude, origin.latitude, 0),
    new Cartesian3(),
  );
  const p2 = Cartesian3.normalize(
    Cartesian3.fromDegrees(antipode.longitude, antipode.latitude, 0),
    new Cartesian3(),
  );
  // Choose a perpendicular waypoint on the equator 90° east of origin for a clean meridian arc.
  const midDir = Cartesian3.normalize(
    Cartesian3.fromDegrees(wrapLongitude(origin.longitude + 90), 0, 0),
    new Cartesian3(),
  );

  const points: Cartesian3[] = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const angle = t * Math.PI;
    const dir = Cartesian3.normalize(
      Cartesian3.add(
        Cartesian3.multiplyByScalar(p1, Math.cos(angle), new Cartesian3()),
        Cartesian3.multiplyByScalar(midDir, Math.sin(angle), new Cartesian3()),
        new Cartesian3(),
      ),
      new Cartesian3(),
    );
    // Arch gracefully to 1,400 km peak altitude over the limb and land cleanly on both pins.
    const lift = Math.sin(angle) * 1_400_000 + 8000;
    const surface = Ellipsoid.WGS84.scaleToGeodeticSurface(dir, new Cartesian3());
    const carto = Ellipsoid.WGS84.cartesianToCartographic(surface);
    points.push(Cartesian3.fromRadians(carto.longitude, carto.latitude, lift));
  }
  // Ensure exact endpoints match origin & antipode
  points[0] = Cartesian3.fromDegrees(origin.longitude, origin.latitude, 8000);
  points[points.length - 1] = Cartesian3.fromDegrees(
    antipode.longitude,
    antipode.latitude,
    8000,
  );
  void p2;
  return points;
}

/**
 * Project a true-scale local (eastKm, northKm) ring onto WGS84 centered at (latDeg, lonDeg)
 * using spherical geodesic destination math so size stays invariant across all latitudes.
 */
export function projectGeodesicRing(
  centerLatDeg: number,
  centerLonDeg: number,
  ringKm: [number, number][],
  heightMeters = 4000,
): Cartesian3[] {
  const lat1 = CesiumMath.toRadians(centerLatDeg);
  const lon1 = CesiumMath.toRadians(centerLonDeg);
  const sinLat1 = Math.sin(lat1);
  const cosLat1 = Math.cos(lat1);

  return ringKm.map(([eastKm, northKm]) => {
    const distM = Math.hypot(eastKm, northKm) * 1000;
    if (distM === 0) {
      return Cartesian3.fromDegrees(centerLonDeg, centerLatDeg, heightMeters);
    }
    const bearing = Math.atan2(eastKm, northKm);
    // Euler directional radius of curvature on WGS84 for azimuth-accurate footprints.
    const denom = 1 - WGS84_E2 * sinLat1 * sinLat1;
    const sqrtDenom = Math.sqrt(denom);
    const nRadius = WGS84_A / sqrtDenom;
    const mRadius = (WGS84_A * (1 - WGS84_E2)) / (denom * sqrtDenom);
    const cosB = Math.cos(bearing);
    const sinB = Math.sin(bearing);
    const localRadius =
      (mRadius * nRadius) / (nRadius * cosB * cosB + mRadius * sinB * sinB);
    const angularDist = distM / localRadius;
    const sinD = Math.sin(angularDist);
    const cosD = Math.cos(angularDist);

    const lat2 = Math.asin(
      CesiumMath.clamp(
        sinLat1 * cosD + cosLat1 * sinD * Math.cos(bearing),
        -1,
        1,
      ),
    );
    const lon2 =
      lon1 +
      Math.atan2(
        Math.sin(bearing) * sinD * cosLat1,
        cosD - sinLat1 * Math.sin(lat2),
      );
    return Cartesian3.fromRadians(lon2, lat2, heightMeters);
  });
}
