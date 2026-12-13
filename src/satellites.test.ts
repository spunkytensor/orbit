// SPDX-FileCopyrightText: 2026 Matt Curfman, Spunky Tensor LLC
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { Cartesian3, JulianDate } from "cesium";
import {
  CRAFTS,
  propagateOrbit,
  sampleFootprintCircle,
  sampleOrbitArc,
  surfaceDistanceKm,
} from "./satellites";

describe("orbital propagation", () => {
  const iss = CRAFTS.find((c) => c.id === "iss")!;
  const landsat = CRAFTS.find((c) => c.id === "landsat9")!;

  it("propagates ISS within physical LEO altitude, inclination, speed, and period bounds", () => {
    const time = JulianDate.fromIso8601("2026-12-13T18:00:00Z");
    const state = propagateOrbit(iss.fallback, time);

    expect(state.altitudeKm).toBeGreaterThan(380);
    expect(state.altitudeKm).toBeLessThan(450);
    expect(Math.abs(state.latitude)).toBeLessThanOrEqual(52);
    expect(state.speedKmS).toBeGreaterThan(7.5);
    expect(state.speedKmS).toBeLessThan(7.8);
    expect(state.periodMinutes).toBeGreaterThan(91);
    expect(state.periodMinutes).toBeLessThan(95);
    expect(state.footprintRadiusKm).toBeGreaterThan(2000);
    expect(state.footprintRadiusKm).toBeLessThan(2600);
  });

  it("advances along the orbit and closes near one full orbital period in inertial space", () => {
    const t0 = JulianDate.fromIso8601("2026-12-13T12:00:00Z");
    const s0 = propagateOrbit(iss.fallback, t0);
    const tQuarter = JulianDate.addMinutes(t0, s0.periodMinutes / 4, new JulianDate());
    const sQuarter = propagateOrbit(iss.fallback, tQuarter);
    const tFull = JulianDate.addMinutes(t0, s0.periodMinutes, new JulianDate());
    const sFull = propagateOrbit(iss.fallback, tFull);

    // After 1/4 orbit the spacecraft moves ~90 degrees (~9,600 km chord).
    expect(
      Cartesian3.distance(s0.positionInertial, sQuarter.positionInertial),
    ).toBeGreaterThan(8_500_000);
    // After one full nodal period inertial position returns close to start (J2 drift only).
    expect(
      Cartesian3.distance(s0.positionInertial, sFull.positionInertial),
    ).toBeLessThan(150_000);
  });

  it("places sun-synchronous Landsat 9 at ~700 km altitude with polar reach", () => {
    const base = JulianDate.fromIso8601("2026-12-13T12:00:00Z");
    let maxLat = 0;
    for (let m = 0; m < 100; m += 2) {
      const s = propagateOrbit(
        landsat.fallback,
        JulianDate.addMinutes(base, m, new JulianDate()),
      );
      expect(s.altitudeKm).toBeGreaterThan(680);
      expect(s.altitudeKm).toBeLessThan(740);
      maxLat = Math.max(maxLat, Math.abs(s.latitude));
    }
    expect(maxLat).toBeGreaterThan(75);
  });

  it("samples closed geodesic footprint circles and continuous orbital arcs", () => {
    const t0 = JulianDate.fromIso8601("2026-12-13T18:00:00Z");
    const arc = sampleOrbitArc(iss.fallback, t0, 10, 40, 2);
    expect(arc.length).toBe(26);

    const ring = sampleFootprintCircle(25, -40, 2200, 36);
    expect(ring.length).toBe(37);
    expect(Cartesian3.distance(ring[0], ring[ring.length - 1])).toBeLessThan(1);
  });

  it("computes surface distance accurately on WGS84", () => {
    // 1 degree of longitude at the equator is ~111.32 km.
    expect(surfaceDistanceKm(0, 0, 0, 1)).toBeCloseTo(111.32, 1);
  });
});
