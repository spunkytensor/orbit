// SPDX-FileCopyrightText: 2026 Matt Curfman, Spunky Tensor LLC
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { Cartesian3, Ellipsoid, EllipsoidGeodesic } from "cesium";
import {
  SCALE_SHAPES,
  computeAntipode,
  projectGeodesicRing,
  sampleAntipodeArc,
} from "./compare";

describe("antipode and true-scale geodesic comparator", () => {
  it("computes exact antipodes and Earth-diameter chord distances", () => {
    // Madrid (40.417, -3.704) -> New Zealand (~-40.417, 176.296)
    const madrid = computeAntipode(40.417, -3.704);
    expect(madrid.antipode.latitude).toBeCloseTo(-40.417, 3);
    expect(madrid.antipode.longitude).toBeCloseTo(176.296, 3);
    expect(madrid.chordKm).toBeGreaterThan(12710);
    expect(madrid.chordKm).toBeLessThan(12760);
    expect(madrid.surfaceKm).toBeGreaterThan(19950);
    expect(madrid.surfaceKm).toBeLessThan(20050);

    // Equatorial diameter exceeds polar diameter on WGS84 oblate spheroid.
    const equator = computeAntipode(0, 0);
    const pole = computeAntipode(90, 0);
    expect(equator.chordKm).toBeGreaterThan(pole.chordKm + 35);
  });

  it("samples an elevated great-circle arc connecting exact origin and antipode", () => {
    const res = computeAntipode(35.68, 139.77);
    const arc = sampleAntipodeArc(res.origin, res.antipode, 64);
    expect(arc.length).toBe(65);
    const midHeight = Ellipsoid.WGS84.cartesianToCartographic(arc[32]).height;
    expect(midHeight).toBeGreaterThan(1_000_000);
  });

  it("keeps true geodesic radius invariant from equator to high latitude (no Mercator distortion)", () => {
    const olympus = SCALE_SHAPES.find((s) => s.id === "olympus-mons")!;
    const atEquator = projectGeodesicRing(0, 0, olympus.ringsKm[0], 0);
    const atNorway = projectGeodesicRing(65, 10, olympus.ringsKm[0], 0);

    const measureSpanKm = (ring: Cartesian3[]) => {
      // Opposite indices (0 and half) span the full diameter across the center.
      const half = Math.floor((ring.length - 1) / 2);
      const geo = new EllipsoidGeodesic(
        Ellipsoid.WGS84.cartesianToCartographic(ring[0]),
        Ellipsoid.WGS84.cartesianToCartographic(ring[half]),
      );
      return geo.surfaceDistance / 1000;
    };

    // Spherical projection on oblate WGS84 stays within ~0.3% (vs >230% Mercator stretch at 65°N).
    expect(Math.abs(measureSpanKm(atEquator) - 600)).toBeLessThan(2);
    expect(Math.abs(measureSpanKm(atNorway) - 600)).toBeLessThan(2);
  });
});
