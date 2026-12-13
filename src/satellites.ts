// SPDX-FileCopyrightText: 2026 Matt Curfman, Spunky Tensor LLC
// SPDX-License-Identifier: Apache-2.0

import {
  Cartesian3,
  Ellipsoid,
  EllipsoidGeodesic,
  JulianDate,
  Math as CesiumMath,
  Matrix3,
  Simon1994PlanetaryPositions,
  Transforms,
} from "cesium";

const MU_KM3_S2 = 398600.4418;
const RE_KM = 6378.137;
const J2 = 1.08262668e-3;
const SECONDS_PER_DAY = 86400;
const EARTH_ROTATION_RAD_S = 7.2921150e-5;

export interface OrbitalElements {
  OBJECT_NAME: string;
  NORAD_CAT_ID: number;
  EPOCH: string;
  MEAN_MOTION: number; // rev/day
  ECCENTRICITY: number;
  INCLINATION: number; // deg
  RA_OF_ASC_NODE: number; // deg
  ARG_OF_PERICENTER: number; // deg
  MEAN_ANOMALY: number; // deg
  MEAN_MOTION_DOT: number; // rev/day^2
}

export interface CraftDefinition {
  id: string;
  noradId: number;
  name: string;
  shortName: string;
  role: string;
  color: string;
  fallback: OrbitalElements;
}

export interface SatelliteState {
  position: Cartesian3;
  velocityFixed: Cartesian3;
  positionInertial: Cartesian3;
  latitude: number;
  longitude: number;
  altitudeKm: number;
  speedKmS: number;
  footprintRadiusKm: number;
  periodMinutes: number;
  headingRad: number;
  sunlit: boolean;
}

/** Up-to-date bundled GP elements so orbital demos work immediately offline. */
export const CRAFTS: CraftDefinition[] = [
  {
    id: "iss",
    noradId: 25544,
    name: "International Space Station",
    shortName: "ISS",
    role: "Crewed orbital laboratory",
    color: "#9de0bd",
    fallback: {
      OBJECT_NAME: "ISS (ZARYA)",
      NORAD_CAT_ID: 25544,
      EPOCH: "2026-12-13T10:50:56.490144Z",
      MEAN_MOTION: 15.49861261,
      ECCENTRICITY: 0.000715,
      INCLINATION: 51.6311,
      RA_OF_ASC_NODE: 132.8755,
      ARG_OF_PERICENTER: 124.8915,
      MEAN_ANOMALY: 235.2746,
      MEAN_MOTION_DOT: 5.199e-5,
    },
  },
  {
    id: "hst",
    noradId: 20580,
    name: "Hubble Space Telescope",
    shortName: "HUBBLE",
    role: "Deep-space optical observatory",
    color: "#7dd3fc",
    fallback: {
      OBJECT_NAME: "HST",
      NORAD_CAT_ID: 20580,
      EPOCH: "2026-12-13T04:39:22.729248Z",
      MEAN_MOTION: 15.32612111,
      ECCENTRICITY: 0.0001969,
      INCLINATION: 28.4741,
      RA_OF_ASC_NODE: 295.4308,
      ARG_OF_PERICENTER: 342.9977,
      MEAN_ANOMALY: 17.0553,
      MEAN_MOTION_DOT: 5.051e-5,
    },
  },
  {
    id: "landsat9",
    noradId: 49260,
    name: "Landsat 9",
    shortName: "LANDSAT 9",
    role: "Earth land-surface imager",
    color: "#f5c878",
    fallback: {
      OBJECT_NAME: "LANDSAT 9",
      NORAD_CAT_ID: 49260,
      EPOCH: "2026-12-13T10:11:24.366048Z",
      MEAN_MOTION: 14.57110975,
      ECCENTRICITY: 0.0001116,
      INCLINATION: 98.2094,
      RA_OF_ASC_NODE: 55.2367,
      ARG_OF_PERICENTER: 101.5851,
      MEAN_ANOMALY: 258.5473,
      MEAN_MOTION_DOT: 2.21e-6,
    },
  },
  {
    id: "aqua",
    noradId: 27424,
    name: "NASA Aqua",
    shortName: "AQUA",
    role: "Ocean & climate observatory",
    color: "#c4b5fd",
    fallback: {
      OBJECT_NAME: "AQUA",
      NORAD_CAT_ID: 27424,
      EPOCH: "2026-12-13T13:22:22.327104Z",
      MEAN_MOTION: 14.62228528,
      ECCENTRICITY: 0.000132,
      INCLINATION: 98.4526,
      RA_OF_ASC_NODE: 320.6714,
      ARG_OF_PERICENTER: 96.8985,
      MEAN_ANOMALY: 23.9674,
      MEAN_MOTION_DOT: 3.16e-6,
    },
  },
];

function normalizeEpoch(epoch: string): string {
  return epoch.endsWith("Z") ? epoch : `${epoch}Z`;
}

function solveKepler(meanAnomalyRad: number, eccentricity: number): number {
  const m =
    ((meanAnomalyRad % CesiumMath.TWO_PI) + CesiumMath.TWO_PI) %
    CesiumMath.TWO_PI;
  let E = m + eccentricity * Math.sin(m);
  for (let i = 0; i < 6; i++) {
    const f = E - eccentricity * Math.sin(E) - m;
    const fp = 1 - eccentricity * Math.cos(E);
    E -= f / fp;
  }
  return E;
}

/** Analytical J2-perturbed Keplerian propagator using Cesium's TEME-to-ECEF frame. */
export function propagateOrbit(
  elements: OrbitalElements,
  time: JulianDate,
): SatelliteState {
  const epoch = JulianDate.fromIso8601(normalizeEpoch(elements.EPOCH));
  const dtSeconds = JulianDate.secondsDifference(time, epoch);
  const dtDays = dtSeconds / SECONDS_PER_DAY;

  const n0 = (elements.MEAN_MOTION * CesiumMath.TWO_PI) / SECONDS_PER_DAY; // rad/s
  const a = Math.cbrt(MU_KM3_S2 / (n0 * n0)); // semi-major axis in km
  const e = elements.ECCENTRICITY;
  const inc = CesiumMath.toRadians(elements.INCLINATION);
  const p = a * (1 - e * e);

  // Secular J2 perturbations (nodal precession and apsidal rotation)
  const j2Factor = -1.5 * n0 * J2 * Math.pow(RE_KM / p, 2);
  const raanDot = j2Factor * Math.cos(inc);
  const argpDot = -0.5 * j2Factor * (5 * Math.cos(inc) * Math.cos(inc) - 1);

  const raan = CesiumMath.toRadians(elements.RA_OF_ASC_NODE) + raanDot * dtSeconds;
  const argp =
    CesiumMath.toRadians(elements.ARG_OF_PERICENTER) + argpDot * dtSeconds;
  const meanAnomaly =
    CesiumMath.toRadians(elements.MEAN_ANOMALY) +
    n0 * dtSeconds +
    elements.MEAN_MOTION_DOT * CesiumMath.TWO_PI * dtDays * dtDays;

  const E = solveKepler(meanAnomaly, e);
  const cosE = Math.cos(E);
  const sinE = Math.sin(E);
  const sqrtOneMinusE2 = Math.sqrt(1 - e * e);
  const rKm = a * (1 - e * cosE);

  // Perifocal coordinates (km and km/s)
  const xOrb = a * (cosE - e);
  const yOrb = a * sqrtOneMinusE2 * sinE;
  const vFactor = Math.sqrt(MU_KM3_S2 * a) / rKm;
  const vxOrb = -vFactor * sinE;
  const vyOrb = vFactor * sqrtOneMinusE2 * cosE;

  // Rotation from perifocal to ECI (TEME)
  const cosO = Math.cos(raan);
  const sinO = Math.sin(raan);
  const cosW = Math.cos(argp);
  const sinW = Math.sin(argp);
  const cosI = Math.cos(inc);
  const sinI = Math.sin(inc);

  const px = cosO * cosW - sinO * sinW * cosI;
  const py = sinO * cosW + cosO * sinW * cosI;
  const pz = sinW * sinI;
  const qx = -cosO * sinW - sinO * cosW * cosI;
  const qy = -sinO * sinW + cosO * cosW * cosI;
  const qz = cosW * sinI;

  const rxEci = (px * xOrb + qx * yOrb) * 1000;
  const ryEci = (py * xOrb + qy * yOrb) * 1000;
  const rzEci = (pz * xOrb + qz * yOrb) * 1000;

  const vxEci = (px * vxOrb + qx * vyOrb) * 1000;
  const vyEci = (py * vxOrb + qy * vyOrb) * 1000;
  const vzEci = (pz * vxOrb + qz * vyOrb) * 1000;

  const positionInertial = new Cartesian3(rxEci, ryEci, rzEci);
  const rotation =
    Transforms.computeTemeToPseudoFixedMatrix(time) ??
    Transforms.computeIcrfToFixedMatrix(time) ??
    Matrix3.IDENTITY;

  const position = Matrix3.multiplyByVector(
    rotation,
    positionInertial,
    new Cartesian3(),
  );
  const velRot = Matrix3.multiplyByVector(
    rotation,
    new Cartesian3(vxEci, vyEci, vzEci),
    new Cartesian3(),
  );
  // Subtract Earth's sidereal rotation (omega x r) for ground-relative velocity.
  const velocityFixed = new Cartesian3(
    velRot.x + EARTH_ROTATION_RAD_S * position.y,
    velRot.y - EARTH_ROTATION_RAD_S * position.x,
    velRot.z,
  );

  const carto = Ellipsoid.WGS84.cartesianToCartographic(position);
  const altitudeKm = Math.max(0, carto.height / 1000);
  const speedKmS = Math.hypot(vxOrb, vyOrb);
  const footprintRadiusKm =
    RE_KM * Math.acos(Math.min(1, RE_KM / (RE_KM + altitudeKm)));
  const periodMinutes = 1440 / elements.MEAN_MOTION;

  // Forward ground-track azimuth (clockwise from North)
  const enu = Transforms.eastNorthUpToFixedFrame(position);
  const east = new Cartesian3(enu[0], enu[1], enu[2]);
  const north = new Cartesian3(enu[4], enu[5], enu[6]);
  const headingRad = Math.atan2(
    Cartesian3.dot(velocityFixed, east),
    Cartesian3.dot(velocityFixed, north),
  );

  // Cylindrical Earth shadow test for spacecraft sunlit state
  const sunEci =
    Simon1994PlanetaryPositions.computeSunPositionInEarthInertialFrame(
      time,
      new Cartesian3(),
    );
  const sunDir = Cartesian3.normalize(sunEci, new Cartesian3());
  const alongSun = Cartesian3.dot(positionInertial, sunDir);
  let sunlit = true;
  if (alongSun < 0) {
    const proj = Cartesian3.multiplyByScalar(sunDir, alongSun, new Cartesian3());
    const perp = Cartesian3.subtract(positionInertial, proj, new Cartesian3());
    sunlit = Cartesian3.magnitude(perp) > Ellipsoid.WGS84.minimumRadius;
  }

  return {
    position,
    velocityFixed,
    positionInertial,
    latitude: CesiumMath.toDegrees(carto.latitude),
    longitude: CesiumMath.toDegrees(carto.longitude),
    altitudeKm,
    speedKmS,
    footprintRadiusKm,
    periodMinutes,
    headingRad,
    sunlit,
  };
}

/** Sample a smooth ground-frame orbital arc around `centerTime`. */
export function sampleOrbitArc(
  elements: OrbitalElements,
  centerTime: JulianDate,
  pastMinutes = 20,
  futureMinutes = 80,
  stepMinutes = 1,
): Cartesian3[] {
  const points: Cartesian3[] = [];
  for (let m = -pastMinutes; m <= futureMinutes; m += stepMinutes) {
    const t = JulianDate.addMinutes(centerTime, m, new JulianDate());
    points.push(propagateOrbit(elements, t).position);
  }
  return points;
}

/** Sample a closed geodesic circle on WGS84 representing the craft's horizon visibility. */
export function sampleFootprintCircle(
  latitudeDeg: number,
  longitudeDeg: number,
  radiusKm: number,
  segments = 72,
): Cartesian3[] {
  const lat1 = CesiumMath.toRadians(latitudeDeg);
  const lon1 = CesiumMath.toRadians(longitudeDeg);
  const angularDist = (radiusKm * 1000) / Ellipsoid.WGS84.maximumRadius;
  const sinLat1 = Math.sin(lat1);
  const cosLat1 = Math.cos(lat1);
  const sinD = Math.sin(angularDist);
  const cosD = Math.cos(angularDist);
  const ring: Cartesian3[] = [];
  for (let i = 0; i <= segments; i++) {
    const bearing = (i / segments) * CesiumMath.TWO_PI;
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
    ring.push(Cartesian3.fromRadians(lon2, lat2, 4000));
  }
  return ring;
}

/** Surface geodesic distance from craft sub-satellite point to an observer location. */
export function surfaceDistanceKm(
  lat1Deg: number,
  lon1Deg: number,
  lat2Deg: number,
  lon2Deg: number,
): number {
  const geo = new EllipsoidGeodesic(
    Ellipsoid.WGS84.cartesianToCartographic(
      Cartesian3.fromDegrees(lon1Deg, lat1Deg),
    ),
    Ellipsoid.WGS84.cartesianToCartographic(
      Cartesian3.fromDegrees(lon2Deg, lat2Deg),
    ),
  );
  return geo.surfaceDistance / 1000;
}

/** Fetch fresh GP elements from CelesTrak, falling back silently if offline. */
export async function fetchLiveElements(
  craft: CraftDefinition,
  signal?: AbortSignal,
): Promise<OrbitalElements> {
  try {
    const response = await fetch(
      `https://celestrak.org/NORAD/elements/gp.php?CATNR=${craft.noradId}&FORMAT=JSON`,
      { signal },
    );
    if (!response.ok) return craft.fallback;
    const data = (await response.json()) as OrbitalElements[];
    if (Array.isArray(data) && data[0]?.MEAN_MOTION > 0) {
      return data[0];
    }
    return craft.fallback;
  } catch {
    return craft.fallback;
  }
}
