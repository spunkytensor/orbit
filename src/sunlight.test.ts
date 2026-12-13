// SPDX-FileCopyrightText: 2026 Matt Curfman, Spunky Tensor LLC
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { JulianDate } from "cesium";
import {
  SEASON_PRESETS,
  dawnLongitude,
  formatUtcDate,
  formatUtcTime,
  nightLightsAlpha,
  setUtcMinutesOfDay,
  subsolarPoint,
  utcMinutesOfDay,
  wrapLongitude,
} from "./sunlight";

describe("solar ephemeris and terminator", () => {
  it("places subsolar latitude near the tropics on solstices and equator on equinoxes", () => {
    const byId = new Map(SEASON_PRESETS.map((p) => [p.id, p]));
    const mar = subsolarPoint(JulianDate.fromIso8601(byId.get("mar-equinox")!.iso));
    const jun = subsolarPoint(JulianDate.fromIso8601(byId.get("jun-solstice")!.iso));
    const sep = subsolarPoint(JulianDate.fromIso8601(byId.get("sep-equinox")!.iso));
    const dec = subsolarPoint(JulianDate.fromIso8601(byId.get("dec-solstice")!.iso));

    expect(Math.abs(mar.latitude)).toBeLessThan(0.5);
    expect(jun.latitude).toBeGreaterThan(23.2);
    expect(jun.latitude).toBeLessThan(23.6);
    expect(Math.abs(sep.latitude)).toBeLessThan(0.5);
    expect(dec.latitude).toBeLessThan(-23.2);
    expect(dec.latitude).toBeGreaterThan(-23.6);
  });

  it("moves the subsolar longitude westward ~90 degrees every 6 hours", () => {
    const noon = subsolarPoint(JulianDate.fromIso8601("2026-06-21T12:00:00Z"));
    const evening = subsolarPoint(JulianDate.fromIso8601("2026-06-21T18:00:00Z"));
    expect(Math.abs(noon.longitude)).toBeLessThan(2);
    expect(evening.longitude).toBeCloseTo(-90, 0);
  });

  it("computes sunrise terminator 90 degrees west of subsolar meridian with antimeridian wrap", () => {
    expect(dawnLongitude(0)).toBe(-90);
    expect(dawnLongitude(90)).toBe(0);
    expect(dawnLongitude(-120)).toBe(150);
    expect(wrapLongitude(185)).toBe(-175);
    expect(wrapLongitude(-185)).toBe(175);
  });

  it("fades Black Marble smoothly between orbital and close-up altitudes", () => {
    expect(nightLightsAlpha(100_000)).toBe(0);
    expect(nightLightsAlpha(250_000)).toBe(0);
    expect(nightLightsAlpha(825_000)).toBeCloseTo(0.5, 2);
    expect(nightLightsAlpha(1_400_000)).toBe(1);
    expect(nightLightsAlpha(19_000_000)).toBe(1);
  });

  it("updates UTC minutes while preserving the UTC calendar day", () => {
    const base = JulianDate.fromIso8601("2026-06-21T08:24:00Z");
    expect(utcMinutesOfDay(base)).toBe(8 * 60 + 24);
    const updated = setUtcMinutesOfDay(base, 21 * 60 + 15);
    expect(formatUtcTime(updated)).toBe("21:15 UTC");
    expect(formatUtcDate(updated)).toBe("Jun 21, 2026");
  });
});
