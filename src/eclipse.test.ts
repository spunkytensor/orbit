// SPDX-FileCopyrightText: 2026 Matt Curfman, Spunky Tensor LLC
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { JulianDate } from "cesium";
import {
  ECLIPSE_EVENTS,
  computeEclipseShadow,
  computeLunarTelemetry,
  sampleEclipsePath,
} from "./eclipse";

describe("solar eclipse shadow geometry", () => {
  it("intersects Earth with a total umbra during every curated eclipse peak", () => {
    for (const event of ECLIPSE_EVENTS) {
      const shadow = computeEclipseShadow(JulianDate.fromIso8601(event.peakIso));
      expect(shadow, `expected shadow for ${event.id}`).not.toBeNull();
      expect(shadow!.total).toBe(true);
      expect(shadow!.umbraRadiusKm).toBeGreaterThan(50);
      expect(shadow!.umbraRadiusKm).toBeLessThan(180);
      expect(shadow!.penumbraRadiusKm).toBeGreaterThan(3000);
      expect(shadow!.penumbraRadiusKm).toBeLessThan(4000);
      expect(shadow!.umbraRing.length).toBe(48);
      expect(shadow!.penumbraRing.length).toBe(64);
    }
  });

  it("places the Aug 12, 2026 greatest eclipse over the North Atlantic / Iceland region", () => {
    const aug2026 = ECLIPSE_EVENTS.find((e) => e.id === "2026-aug-12")!;
    const peak = computeEclipseShadow(JulianDate.fromIso8601(aug2026.peakIso))!;
    expect(peak.latitude).toBeGreaterThan(55);
    expect(peak.latitude).toBeLessThan(72);
    expect(peak.longitude).toBeGreaterThan(-38);
    expect(peak.longitude).toBeLessThan(-10);

    const path = sampleEclipsePath(aug2026, 180);
    expect(path.length).toBeGreaterThan(20);
  });

  it("places the Aug 2, 2027 greatest eclipse over North Africa / Egypt", () => {
    const aug2027 = ECLIPSE_EVENTS.find((e) => e.id === "2027-aug-02")!;
    const peak = computeEclipseShadow(JulianDate.fromIso8601(aug2027.peakIso))!;
    expect(peak.latitude).toBeGreaterThan(18);
    expect(peak.latitude).toBeLessThan(34);
    expect(peak.longitude).toBeGreaterThan(20);
    expect(peak.longitude).toBeLessThan(42);
  });

  it("returns null outside of eclipse syzygy", () => {
    const nonEclipse = computeEclipseShadow(
      JulianDate.fromIso8601("2026-08-20T12:00:00Z"),
    );
    expect(nonEclipse).toBeNull();
  });

  it("reports New Moon (~0% illumination) during a solar eclipse and realistic Earth-Moon distance", () => {
    const aug2026 = ECLIPSE_EVENTS[0];
    const lunar = computeLunarTelemetry(JulianDate.fromIso8601(aug2026.peakIso));
    expect(lunar.distanceKm).toBeGreaterThan(350_000);
    expect(lunar.distanceKm).toBeLessThan(410_000);
    expect(lunar.illuminationPct).toBeLessThan(1.5);
    expect(lunar.phaseName).toBe("New Moon");
    expect(lunar.elongationDeg).toBeLessThan(2);
  });
});
