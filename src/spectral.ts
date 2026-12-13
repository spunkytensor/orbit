// SPDX-FileCopyrightText: 2026 Matt Curfman, Spunky Tensor LLC
// SPDX-License-Identifier: Apache-2.0

import {
  Credit,
  UrlTemplateImageryProvider,
  WebMercatorTilingScheme,
} from "cesium";

export interface SpectralLayerDef {
  id: string;
  name: string;
  shortName: string;
  subtitle: string;
  gibsLayer: string;
  tileMatrixSet: string;
  maxLevel: number;
  format: "jpeg" | "png";
  swatch: string;
  legend: string;
}

export const SPECTRAL_LAYERS: SpectralLayerDef[] = [
  {
    id: "true-color",
    name: "Daily Clouds & Earth",
    shortName: "LIVE CLOUDS",
    subtitle: "NOAA-20 VIIRS true color",
    gibsLayer: "VIIRS_NOAA20_CorrectedReflectance_TrueColor",
    tileMatrixSet: "GoogleMapsCompatible_Level9",
    maxLevel: 9,
    format: "jpeg",
    swatch: "#dbeafe",
    legend: "Daily visible reflectance showing cyclones, cloud decks, and dust.",
  },
  {
    id: "false-color",
    name: "Ice, Forests & Fire",
    shortName: "SWIR BANDS",
    subtitle: "VIIRS M11-I2-I1 false color",
    gibsLayer: "VIIRS_NOAA20_CorrectedReflectance_BandsM11-I2-I1",
    tileMatrixSet: "GoogleMapsCompatible_Level9",
    maxLevel: 9,
    format: "jpeg",
    swatch: "#34d399",
    legend: "Cyan snow & ice, emerald vegetation, red-orange thermal hotspots.",
  },
  {
    id: "sst",
    name: "Sea Surface Temp",
    shortName: "OCEAN TEMP",
    subtitle: "GHRSST MUR global ocean thermal",
    gibsLayer: "GHRSST_L4_MUR_Sea_Surface_Temperature",
    tileMatrixSet: "GoogleMapsCompatible_Level7",
    maxLevel: 7,
    format: "png",
    swatch: "#f97316",
    legend: "Cold polar currents in indigo to warm tropical currents in crimson.",
  },
  {
    id: "chlorophyll",
    name: "Ocean Chlorophyll",
    shortName: "CHLOROPHYLL",
    subtitle: "MODIS Aqua marine biosphere",
    gibsLayer: "MODIS_Aqua_L2_Chlorophyll_A",
    tileMatrixSet: "GoogleMapsCompatible_Level7",
    maxLevel: 7,
    format: "png",
    swatch: "#2dd4bf",
    legend: "Phytoplankton blooms and nutrient-rich coastal upwelling zones.",
  },
  {
    id: "precipitation",
    name: "Global Rainfall",
    shortName: "PRECIPITATION",
    subtitle: "NASA GPM IMERG rainfall rate",
    gibsLayer: "IMERG_Precipitation_Rate",
    tileMatrixSet: "GoogleMapsCompatible_Level6",
    maxLevel: 6,
    format: "png",
    swatch: "#60a5fa",
    legend: "Daily precipitation corridors and atmospheric rivers.",
  },
];

export function formatIsoDateUtc(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function formatShortDate(isoDate: string): string {
  const date = new Date(`${isoDate}T00:00:00Z`);
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

/**
 * Build a sequence of recent UTC dates settled in NASA GIBS archives.
 * Most daily L2/L4 products are complete 3 days prior to current UTC date.
 */
export function recentGibsDates(
  referenceDate = new Date(),
  days = 7,
  lagDays = 3,
): string[] {
  const result: string[] = [];
  const endMs =
    Date.UTC(
      referenceDate.getUTCFullYear(),
      referenceDate.getUTCMonth(),
      referenceDate.getUTCDate(),
    ) -
    lagDays * 86_400_000;
  for (let offset = days - 1; offset >= 0; offset--) {
    result.push(formatIsoDateUtc(new Date(endMs - offset * 86_400_000)));
  }
  return result;
}

export function buildGibsTileUrl(layer: SpectralLayerDef, isoDate: string): string {
  return `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/${layer.gibsLayer}/default/${isoDate}/${layer.tileMatrixSet}/{z}/{y}/{x}.${layer.format}`;
}

export function createSpectralProvider(
  layer: SpectralLayerDef,
  isoDate: string,
): UrlTemplateImageryProvider {
  return new UrlTemplateImageryProvider({
    url: buildGibsTileUrl(layer, isoDate),
    tilingScheme: new WebMercatorTilingScheme(),
    maximumLevel: layer.maxLevel,
    credit: new Credit(
      `NASA GIBS / ESDIS · ${layer.name} (${isoDate}) · <a href="https://www.earthdata.nasa.gov/engage/open-data-services-software/earthdata-developer-portal/gibs-api" target="_blank" rel="noopener noreferrer">Data attribution</a>`,
      true,
    ),
  });
}
