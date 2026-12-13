// SPDX-FileCopyrightText: 2026 Matt Curfman, Spunky Tensor LLC
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import {
  SPECTRAL_LAYERS,
  buildGibsTileUrl,
  formatShortDate,
  recentGibsDates,
} from "./spectral";

describe("Living Planet NASA GIBS spectral layers", () => {
  it("generates an ordered 7-day sequence ending 3 days behind reference UTC date", () => {
    const ref = new Date("2026-12-13T18:00:00Z");
    const dates = recentGibsDates(ref, 7, 3);
    expect(dates).toEqual([
      "2026-12-04",
      "2026-12-05",
      "2026-12-06",
      "2026-12-07",
      "2026-12-08",
      "2026-12-09",
      "2026-12-10",
    ]);
    expect(formatShortDate(dates[dates.length - 1])).toBe("Dec 10");
  });

  it("constructs valid EPSG:3857 NASA GIBS WMTS tile URLs for every configured layer", () => {
    for (const layer of SPECTRAL_LAYERS) {
      const url = buildGibsTileUrl(layer, "2026-12-10");
      expect(url.startsWith("https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/")).toBe(
        true,
      );
      expect(url).toContain(layer.gibsLayer);
      expect(url).toContain("/2026-12-10/");
      expect(url.endsWith(`/{z}/{y}/{x}.${layer.format}`)).toBe(true);
    }
  });
});
