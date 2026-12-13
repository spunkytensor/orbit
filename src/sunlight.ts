// SPDX-FileCopyrightText: 2026 Matt Curfman, Spunky Tensor LLC
// SPDX-License-Identifier: Apache-2.0

import {
  Cartesian3,
  Credit,
  Ellipsoid,
  JulianDate,
  Math as CesiumMath,
  Matrix3,
  Simon1994PlanetaryPositions,
  Transforms,
  UrlTemplateImageryProvider,
  WebMercatorTilingScheme,
} from "cesium";

export interface SolarPoint {
  latitude: number;
  longitude: number;
}

export interface SeasonPreset {
  id: string;
  label: string;
  shortLabel: string;
  iso: string;
  detail: string;
}

export const SEASON_PRESETS: SeasonPreset[] = [
  {
    id: "mar-equinox",
    label: "Vernal Equinox",
    shortLabel: "Mar Eq",
    iso: "2026-03-20T14:46:00Z",
    detail: "Equal day and night",
  },
  {
    id: "jun-solstice",
    label: "June Solstice",
    shortLabel: "Jun Sol",
    iso: "2026-06-21T08:24:00Z",
    detail: "Arctic midnight sun",
  },
  {
    id: "sep-equinox",
    label: "Autumn Equinox",
    shortLabel: "Sep Eq",
    iso: "2026-09-23T00:05:00Z",
    detail: "Sun over the equator",
  },
  {
    id: "dec-solstice",
    label: "Dec Solstice",
    shortLabel: "Dec Sol",
    iso: "2026-12-21T20:50:00Z",
    detail: "Antarctic midnight sun",
  },
];

export const BLACK_MARBLE_URL =
  "https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_Black_Marble/default/2016-01-01/GoogleMapsCompatible_Level8/{z}/{y}/{x}.png";

export function wrapLongitude(degrees: number): number {
  return ((((degrees + 180) % 360) + 360) % 360) - 180;
}

/** Earth-fixed subsolar latitude and longitude from Cesium's analytical ephemeris. */
export function subsolarPoint(time: JulianDate): SolarPoint {
  const rotation =
    Transforms.computeIcrfToFixedMatrix(time) ??
    Transforms.computeTemeToPseudoFixedMatrix(time);
  const sunInertial =
    Simon1994PlanetaryPositions.computeSunPositionInEarthInertialFrame(
      time,
      new Cartesian3(),
    );
  const sunFixed = Matrix3.multiplyByVector(
    rotation,
    sunInertial,
    new Cartesian3(),
  );
  const unit = Cartesian3.normalize(sunFixed, new Cartesian3());
  const surface = Cartesian3.multiplyByScalar(
    unit,
    Ellipsoid.WGS84.maximumRadius,
    new Cartesian3(),
  );
  const cartographic = Ellipsoid.WGS84.cartesianToCartographic(surface);
  return {
    latitude: CesiumMath.toDegrees(cartographic.latitude),
    longitude: CesiumMath.toDegrees(cartographic.longitude),
  };
}

/** Equatorial longitude of the sunrise terminator (90° west of the subsolar meridian). */
export function dawnLongitude(subsolarLongitude: number): number {
  return wrapLongitude(subsolarLongitude - 90);
}

/** Smoothly fade 500 m Black Marble out at close altitudes so street-level satellite stays sharp. */
export function nightLightsAlpha(altitudeMeters: number): number {
  const minAlt = 250_000;
  const maxAlt = 1_400_000;
  if (altitudeMeters <= minAlt) return 0;
  if (altitudeMeters >= maxAlt) return 1;
  const t = (altitudeMeters - minAlt) / (maxAlt - minAlt);
  return t * t * (3 - 2 * t);
}

export function utcMinutesOfDay(time: JulianDate): number {
  const date = JulianDate.toDate(time);
  return date.getUTCHours() * 60 + date.getUTCMinutes();
}

export function setUtcMinutesOfDay(
  base: JulianDate,
  minutesOfDay: number,
): JulianDate {
  const clamped = Math.max(0, Math.min(1439, Math.round(minutesOfDay)));
  const date = JulianDate.toDate(base);
  date.setUTCHours(Math.floor(clamped / 60), clamped % 60, 0, 0);
  return JulianDate.fromDate(date);
}

export function formatUtcTime(time: JulianDate): string {
  const date = JulianDate.toDate(time);
  const hh = String(date.getUTCHours()).padStart(2, "0");
  const mm = String(date.getUTCMinutes()).padStart(2, "0");
  return `${hh}:${mm} UTC`;
}

export function formatUtcDate(time: JulianDate): string {
  return JulianDate.toDate(time).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function createBlackMarbleProvider(): UrlTemplateImageryProvider {
  return new UrlTemplateImageryProvider({
    url: BLACK_MARBLE_URL,
    tilingScheme: new WebMercatorTilingScheme(),
    maximumLevel: 8,
    credit: new Credit(
      'NASA GIBS / ESDIS · VIIRS Black Marble · <a href="https://www.earthdata.nasa.gov/engage/open-data-services-software/earthdata-developer-portal/gibs-api" target="_blank" rel="noopener noreferrer">Data attribution</a>',
      true,
    ),
  });
}
