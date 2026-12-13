// SPDX-FileCopyrightText: 2026 Matt Curfman, Spunky Tensor LLC
// SPDX-License-Identifier: Apache-2.0

import {
  createIcons,
  Search,
  ArrowUpRight,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Plus,
  Minus,
  Globe2,
  Layers,
  Maximize,
  Compass,
  X,
  MapPin,
  Shuffle,
  Mouse,
  Move,
  Info,
  Check,
  LocateFixed,
  Keyboard,
  Orbit,
  Sun,
  Play,
  Pause,
  Sunrise,
  Sparkles,
  RotateCcw,
  Satellite,
  Eye,
  FastForward,
  Moon,
  ArrowDownUp,
  Ruler,
  Pin,
  ScanEye,
  ChevronsLeftRight,
} from "lucide";
import { JulianDate } from "cesium";
import "cesium/Build/Cesium/Widgets/widgets.css";
import "./style.css";
import {
  createGlobe,
  type ClockState,
  type CompareHudState,
  type EclipseHudState,
  type Globe,
  type SatelliteHudState,
  type SpectralHudState,
} from "./globe";
import {
  places,
  parseCoordinates,
  formatAltitude,
  formatCoordinate,
  formatDistance,
  type Place,
} from "./places";
import {
  SEASON_PRESETS,
  formatUtcDate,
  formatUtcTime,
  setUtcMinutesOfDay,
  subsolarPoint,
  utcMinutesOfDay,
} from "./sunlight";
import { CRAFTS } from "./satellites";
import { ECLIPSE_EVENTS } from "./eclipse";
import { SCALE_SHAPES } from "./compare";
import { SPECTRAL_LAYERS, formatShortDate } from "./spectral";

const icon = (name: string, cls = "") =>
  `<i data-lucide="${name}" class="${cls}"></i>`;
const icons = () =>
  createIcons({
    icons: {
      Search,
      ArrowUpRight,
      ArrowRight,
      ChevronLeft,
      ChevronRight,
      Plus,
      Minus,
      Globe2,
      Layers,
      Maximize,
      Compass,
      X,
      MapPin,
      Shuffle,
      Mouse,
      Move,
      Info,
      Check,
      LocateFixed,
      Keyboard,
      Orbit,
      Sun,
      Play,
      Pause,
      Sunrise,
      Sparkles,
      RotateCcw,
      Satellite,
      Eye,
      FastForward,
      Moon,
      ArrowDownUp,
      Ruler,
      Pin,
      ScanEye,
      ChevronsLeftRight,
    },
  });
const $ = <T extends HTMLElement = HTMLElement>(selector: string) =>
  document.querySelector<T>(selector)!;

$("#app").innerHTML = `
  <main id="globe" aria-label="Interactive 3D Earth. Drag to pan, scroll to zoom. Arrow keys pan; plus and minus zoom." tabindex="0"></main>
  <div class="edge-shade" aria-hidden="true"></div>
  <header class="topbar">
    <button class="brand" id="home" aria-label="Orbit home">${icon("orbit")}<span>ORBIT<span class="brand-dot">.</span></span></button>
    <div class="search-wrap">
      <form id="search-form" class="search-box">${icon("search")}<input id="search" aria-label="Search places or coordinates" placeholder="Search anywhere on Earth" autocomplete="off" /><kbd>/</kbd></form>
      <div id="search-results" class="panel search-results" hidden></div>
    </div>
    <nav aria-label="Main navigation"><button id="explore" class="nav-active">Explore</button><button id="about">About Orbit ${icon("arrow-up-right")}</button><span class="nav-divider"></span><span class="planet-status"><span class="status-dot"></span>A NEW PERSPECTIVE</span></nav>
  </header>

  <section class="intro" id="intro"><div class="eyebrow"><span></span> ONE PLANET. ENDLESS DISCOVERY.</div><h1>A world worth<br/><span>exploring.</span></h1><p>From the big picture<br/>to the smallest wonders.</p><button id="start" class="text-link">Find your next perspective ${icon("arrow-right")}</button></section>

  <div class="view-badge"><span class="status-dot"></span><span id="view-name">EARTH VIEW</span><span class="badge-divider"></span><span id="mode-name">3D EXPLORER</span></div>
  <div id="cupola-banner" class="mode-banner" hidden><span class="status-dot"></span><span id="cupola-banner-text">ISS · 420 km · 7.66 km/s · CUPOLA</span><button id="exit-cupola-banner" type="button">Exit Cupola</button></div>
  <div id="spectral-divider" class="spectral-divider" role="slider" tabindex="0" aria-label="Spectral lens split position" aria-valuemin="12" aria-valuemax="88" aria-valuenow="50" hidden>
    <div class="spectral-line"></div>
    <div class="spectral-handle">${icon("chevrons-left-right")}</div>
    <div class="spectral-tags"><span class="spectral-tag left">SATELLITE</span><span id="spectral-right-tag" class="spectral-tag right">LIVE CLOUDS</span></div>
  </div>

  <aside class="discovery" id="discovery">
    <div class="discovery-heading"><span class="eyebrow">A LITTLE INSPIRATION</span><div><button id="previous" class="mini-button" aria-label="Previous destination">${icon("chevron-left")}</button><span id="card-counter">01 / 06</span><button id="next" class="mini-button" aria-label="Next destination">${icon("chevron-right")}</button><button id="dismiss-discovery" class="mini-button" aria-label="Dismiss place suggestions" title="Dismiss for this session">${icon("x")}</button></div></div>
    <button class="destination-card" id="destination"><div class="card-image"><img id="place-image" src="/images/dolomites.jpg" alt="Dolomites mountain landscape"/><span class="image-tag" id="place-tag">ABOVE THE ALPINE</span><span class="image-arrow">${icon("arrow-up-right")}</span></div><div class="card-content"><h2 id="place-name">The Dolomites</h2><div class="place-region">${icon("map-pin")}<span id="place-region">Italy, Europe</span></div><p id="place-description">Where limestone peaks meet alpine stillness. See the world from a different perspective.</p><div class="card-cta">Take me there ${icon("arrow-right")}</div></div></button>
    <button id="surprise" class="surprise">${icon("shuffle")} Somewhere unexpected</button>
  </aside>

  <div class="navigation-tools" aria-label="Map controls">
    <button id="north" class="compass-button" title="Reset north" aria-label="Reset north"><span>N</span>${icon("compass")}</button>
    <div class="tool-group"><button id="zoom-in" title="Zoom in (+)" aria-label="Zoom in">${icon("plus")}</button><span></span><button id="zoom-out" title="Zoom out (−)" aria-label="Zoom out">${icon("minus")}</button></div>
    <div class="tool-group"><button id="earth-view" title="Return to Earth view (H)" aria-label="Return to Earth view">${icon("globe-2")}</button><button id="closeup" title="Zoom to a 1 km-wide view" aria-label="Zoom to 1 km view">${icon("locate-fixed")}</button><button id="layers" title="Map layers" aria-label="Map layers" aria-expanded="false">${icon("layers")}</button></div>
    <button id="fullscreen" class="standalone" title="Toggle fullscreen" aria-label="Toggle fullscreen">${icon("maximize")}</button>
  </div>

  <section id="layers-panel" class="panel side-panel layers-panel" aria-label="Map layers" hidden>
    <div class="panel-heading"><h2>Your perspective</h2><button class="mini-button" id="close-layers" aria-label="Close layers">${icon("x")}</button></div>
    <span class="eyebrow">EARTH IMAGERY</span>
    <button class="layer-option selected" data-layer="satellite" aria-pressed="true"><span class="layer-thumb satellite-thumb"></span><span><strong>Satellite</strong><small>High-resolution · Esri</small></span>${icon("check")}</button>
    <button class="layer-option" data-layer="nasa" aria-pressed="false"><span class="layer-thumb nasa-thumb"></span><span><strong>Blue Marble</strong><small>Global composite · NASA</small></span>${icon("check")}</button>
    <p class="layer-note">NASA is a 500 m/pixel composite. Choose Satellite for detailed close-up views.</p>
  </section>

  <section id="sunlight-panel" class="panel side-panel" aria-label="Solar terminator and night lights" hidden>
    <div class="panel-heading"><h2>Solar &amp; Night</h2><button class="mini-button" id="close-sunlight" aria-label="Close sunlight controls">${icon("x")}</button></div>
    <div class="clock-readout">
      <div><strong id="solar-time">12:00 UTC</strong><small id="solar-date">Dec 13, 2026</small></div>
      <button id="solar-live" class="pill-chip active" type="button">${icon("rotate-ccw")} Live</button>
    </div>
    <div class="slider-block">
      <div class="slider-labels"><span class="eyebrow">SOLAR TIME (UTC)</span><span id="subsolar-readout" class="mono-meta">0.0° N · 0.0° E</span></div>
      <input id="solar-slider" type="range" min="0" max="1439" step="1" value="720" aria-label="Solar time of day in UTC minutes" />
    </div>
    <div class="control-row">
      <button id="solar-play" class="action-button" type="button">${icon("play")} <span>Play</span></button>
      <div class="chip-group" role="group" aria-label="Playback speed">
        <button class="pill-chip" data-speed="900" type="button">15m/s</button>
        <button class="pill-chip active" data-speed="3600" type="button">1h/s</button>
        <button class="pill-chip" data-speed="10800" type="button">3h/s</button>
      </div>
    </div>
    <span class="eyebrow panel-subhead">SEASONS</span>
    <div class="preset-grid">${SEASON_PRESETS.map((p) => `<button class="preset-chip" data-season="${p.iso}" type="button" title="${p.detail}">${p.shortLabel}</button>`).join("")}</div>
    <div class="panel-divider"></div>
    <button id="night-lights-toggle" class="toggle-row selected" type="button" aria-pressed="true">
      <span class="toggle-icon">${icon("sparkles")}</span>
      <span><strong>City Lights</strong><small>NASA VIIRS Black Marble on night side</small></span>
      <span class="toggle-switch" aria-hidden="true"></span>
    </button>
    <button id="chase-dawn" class="action-button wide" type="button">${icon("sunrise")} <span>Chase the Dawn</span></button>
  </section>

  <section id="satellites-panel" class="panel side-panel" aria-label="Orbital spacecraft tracker" hidden>
    <div class="panel-heading"><h2>Orbital Pass</h2><button class="mini-button" id="close-satellites" aria-label="Close satellite controls">${icon("x")}</button></div>
    <button id="sat-enable-toggle" class="toggle-row" type="button" aria-pressed="false">
      <span class="toggle-icon">${icon("satellite")}</span>
      <span><strong>Live Orbits</strong><small id="sat-source-note">4 spacecraft · track &amp; footprint</small></span>
      <span class="toggle-switch" aria-hidden="true"></span>
    </button>
    <span class="eyebrow panel-subhead" style="margin-top:14px">SPACECRAFT</span>
    <div class="craft-list">${CRAFTS.map((c, idx) => `<button class="craft-card${idx === 0 ? " selected" : ""}" data-craft="${c.id}" type="button"><span class="craft-swatch" style="background:${c.color}"></span><span><strong>${c.name}</strong><small>${c.role}</small></span></button>`).join("")}</div>
    <div class="telemetry-grid">
      <div><span>ALTITUDE</span><strong id="sat-alt">—</strong></div>
      <div><span>SPEED</span><strong id="sat-speed">—</strong></div>
      <div><span>FOOTPRINT</span><strong id="sat-foot">—</strong></div>
      <div><span>LIGHT</span><strong id="sat-light">—</strong></div>
    </div>
    <div class="control-row" style="margin-bottom:0;margin-top:12px">
      <button id="sat-cupola" class="action-button" style="flex:1" type="button">${icon("eye")} <span>Board Cupola</span></button>
      <button id="sat-fast" class="action-button" type="button" title="Toggle 20× orbital motion">${icon("fast-forward")} <span>20×</span></button>
    </div>
  </section>

  <section id="eclipse-panel" class="panel side-panel" aria-label="Solar eclipse simulator and lunar view" hidden>
    <div class="panel-heading"><h2>Eclipses &amp; Moon</h2><button class="mini-button" id="close-eclipse" aria-label="Close eclipse controls">${icon("x")}</button></div>
    <span class="eyebrow panel-subhead">TOTAL SOLAR ECLIPSES</span>
    <div class="craft-list">${ECLIPSE_EVENTS.map((e) => `<button class="craft-card" data-eclipse="${e.id}" type="button"><span class="craft-swatch" style="background:#f5c878"></span><span><strong>${e.dateLabel} · ${e.name}</strong><small>${e.region} · ${e.maxDuration}</small></span></button>`).join("")}</div>
    <div class="slider-block" style="margin-top:12px">
      <div class="slider-labels"><span class="eyebrow">UMBRA PASS</span><span id="eclipse-time" class="mono-meta">—</span></div>
      <input id="eclipse-slider" type="range" min="0" max="1000" step="1" value="500" aria-label="Eclipse timeline scrubber" disabled />
    </div>
    <div class="control-row" style="margin-bottom:10px">
      <button id="eclipse-play" class="action-button" style="flex:1" type="button" disabled>${icon("play")} <span>Play Shadow</span></button>
      <button id="eclipse-clear" class="action-button" type="button">${icon("rotate-ccw")} <span>Clear</span></button>
    </div>
    <div class="telemetry-grid">
      <div><span>UMBRA RADIUS</span><strong id="eclipse-umbra">—</strong></div>
      <div><span>LUNAR PHASE</span><strong id="lunar-phase">—</strong></div>
      <div><span>MOON DISTANCE</span><strong id="lunar-distance">—</strong></div>
      <div><span>ELONGATION</span><strong id="lunar-elongation">—</strong></div>
    </div>
    <button id="focus-moon" class="action-button wide" type="button">${icon("moon")} <span>Frame the Moon</span></button>
  </section>

  <section id="compare-panel" class="panel side-panel" aria-label="Antipode tunnel and true-scale comparator" hidden>
    <div class="panel-heading"><h2>Antipode &amp; Scale</h2><button class="mini-button" id="close-compare" aria-label="Close compare tools">${icon("x")}</button></div>
    <span class="eyebrow panel-subhead">DIG THROUGH EARTH</span>
    <div class="control-row" style="margin-bottom:8px">
      <button id="dig-antipode" class="action-button" style="flex:1" type="button">${icon("arrow-down-up")} <span>Dig to Antipode</span></button>
      <button id="clear-antipode" class="action-button" type="button" hidden>${icon("rotate-ccw")}</button>
    </div>
    <div id="antipode-readout" class="telemetry-grid" style="margin-top:0;margin-bottom:12px" hidden>
      <div><span>ANTIPODE</span><strong id="anti-coords">—</strong></div>
      <div><span>CORE CHORD</span><strong id="anti-chord">—</strong></div>
    </div>
    <div class="panel-divider"></div>
    <div class="slider-labels" style="margin-bottom:8px">
      <span class="eyebrow">TRUE-SCALE FOOTPRINTS</span>
      <button id="scale-follow" class="pill-chip active" type="button" title="Toggle whether the footprint follows globe panning">${icon("pin")} Follow</button>
    </div>
    <div class="craft-list">${SCALE_SHAPES.map((s) => `<button class="craft-card" data-shape="${s.id}" type="button"><span class="craft-swatch" style="background:${s.color}"></span><span><strong>${s.name}</strong><small>${s.spanLabel} · ${s.areaLabel}</small></span></button>`).join("")}</div>
  </section>

  <section id="spectral-panel" class="panel side-panel" aria-label="Living Planet NASA GIBS spectral lens" hidden>
    <div class="panel-heading"><h2>Living Planet</h2><button class="mini-button" id="close-spectral" aria-label="Close spectral lens">${icon("x")}</button></div>
    <div class="control-row" style="margin-bottom:12px">
      <div class="chip-group" role="group" aria-label="Spectral lens view mode">
        <button id="spectral-mode-split" class="pill-chip active" type="button">Split Curtain</button>
        <button id="spectral-mode-full" class="pill-chip" type="button">Full Globe</button>
      </div>
      <button id="spectral-clear" class="pill-chip" type="button">${icon("rotate-ccw")} Off</button>
    </div>
    <span class="eyebrow panel-subhead">NASA GIBS DAILY LAYERS</span>
    <div class="craft-list">${SPECTRAL_LAYERS.map((l) => `<button class="craft-card" data-spectral="${l.id}" type="button"><span class="craft-swatch" style="background:${l.swatch}"></span><span><strong>${l.name}</strong><small>${l.subtitle}</small></span></button>`).join("")}</div>
    <div class="slider-block" style="margin-top:12px;margin-bottom:8px">
      <div class="slider-labels"><span class="eyebrow">7-DAY OBSERVATION</span><span id="spectral-date-label" class="mono-meta">—</span></div>
      <input id="spectral-date-slider" type="range" min="0" max="6" step="1" value="6" aria-label="NASA GIBS observation date" />
    </div>
    <p id="spectral-legend" class="layer-note" style="margin:6px 0 0">Select a NASA GIBS Earth-observation layer to sweep across live satellite imagery.</p>
  </section>

  <nav class="demo-dock" aria-label="Interactive demonstrations">
    <button id="dock-sunlight" class="dock-button" type="button" aria-expanded="false" aria-controls="sunlight-panel">${icon("sun")}<span>Sunlight</span><span class="dock-dot" aria-hidden="true"></span></button>
    <button id="dock-satellites" class="dock-button" type="button" aria-expanded="false" aria-controls="satellites-panel">${icon("satellite")}<span>Satellites</span><span class="dock-dot" aria-hidden="true"></span></button>
    <button id="dock-eclipse" class="dock-button" type="button" aria-expanded="false" aria-controls="eclipse-panel">${icon("moon")}<span>Eclipses</span><span class="dock-dot" aria-hidden="true"></span></button>
    <button id="dock-compare" class="dock-button" type="button" aria-expanded="false" aria-controls="compare-panel">${icon("ruler")}<span>Compare</span><span class="dock-dot" aria-hidden="true"></span></button>
    <button id="dock-spectral" class="dock-button" type="button" aria-expanded="false" aria-controls="spectral-panel">${icon("scan-eye")}<span>Spectral</span><span class="dock-dot" aria-hidden="true"></span></button>
  </nav>

  <div id="toast" class="toast" role="status" hidden></div>
  <div class="interaction-hint">${icon("mouse")} Scroll to zoom <span>·</span>${icon("move")} Drag to explore <button id="help" aria-label="Navigation help">${icon("info")}</button></div>
  <footer class="telemetry"><div class="coordinates"><span id="latitude">22.000° N</span><span id="longitude">22.000° E</span></div><button id="altitude-toggle" class="altitude" type="button"><span>ALTITUDE</span><strong id="altitude">19,000 km</strong></button><div class="scale"><span id="scale-label">GLOBAL VIEW</span><span class="scale-line"></span></div></footer>
  <div class="attribution"><span id="credits"></span><button id="sources">Data & credits</button></div>
  <a class="spunky-watermark" href="https://spunkytensor.ai"><img src="/spunky-tensor-mark.png" alt="Spunky Tensor" draggable="false" /></a>

  <dialog id="dialog"><div class="dialog-top"><span class="eyebrow">A NEW PERSPECTIVE</span><button id="close-dialog" class="mini-button" aria-label="Close dialog">${icon("x")}</button></div><div id="dialog-content"></div></dialog>
`;
icons();

const watermark = $(".spunky-watermark");
const navigationTools = $(".navigation-tools");
const telemetry = $(".telemetry");
const positionWatermark = () => {
  const tray = navigationTools.getBoundingClientRect();
  const footer = telemetry.getBoundingClientRect();
  watermark.style.left = `${tray.left + tray.width / 2}px`;
  watermark.style.top = `${(tray.bottom + footer.top) / 2}px`;
};
const watermarkLayout = new ResizeObserver(positionWatermark);
watermarkLayout.observe(document.body);
watermarkLayout.observe(navigationTools);
watermarkLayout.observe(telemetry);
positionWatermark();

const intro = $("#intro");
const introInteraction = new AbortController();
const dismissIntro = (event: Event) => {
  // Let the intro's own link finish activating before making it inert.
  if (event.type !== "click" && intro.contains(event.target as Node)) return;
  intro.classList.add("away");
  intro.inert = true;
  introInteraction.abort();
};
for (const type of ["pointerdown", "wheel", "keydown", "click", "gesturestart"]) {
  document.addEventListener(type, dismissIntro, {
    passive: true,
    signal: introInteraction.signal,
  });
}

let globe: Globe | undefined;
let selected = 0;
let toastTimer: ReturnType<typeof setTimeout>;
let currentAltitude = 19000000;
let altitudeUnit: "km" | "mi" = "km";

function updateAltitude() {
  const value = formatAltitude(currentAltitude, altitudeUnit);
  const nextUnit = altitudeUnit === "km" ? "miles" : "kilometers";
  $("#altitude").textContent = value;
  $("#altitude-toggle").setAttribute(
    "aria-label",
    `Altitude ${value}. Display in ${nextUnit}`,
  );
  $("#altitude-toggle").setAttribute("title", `Display in ${nextUnit}`);
}

$("#altitude-toggle").onclick = () => {
  altitudeUnit = altitudeUnit === "km" ? "mi" : "km";
  updateAltitude();
};
updateAltitude();

function notify(message: string) {
  $("#toast").textContent = message;
  $("#toast").hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($("#toast").hidden = true), 7000);
}
function ready(action: (g: Globe) => void) {
  if (globe) action(globe);
  else notify("The globe is getting ready. One moment…");
}
function selectCard(index: number) {
  selected = (index + places.length) % places.length;
  const place = places[selected];
  $("#place-name").textContent = place.name;
  $("#place-region").textContent = place.region;
  $("#place-description").textContent = place.description;
  $("#place-tag").textContent = place.tag;
  $("#card-counter").textContent =
    `${String(selected + 1).padStart(2, "0")} / 06`;
  $("#place-image").setAttribute("src", `/images/${place.image}.jpg`);
  $("#place-image").setAttribute("alt", `${place.name} landscape`);
}
function visit(
  place: Pick<Place, "name" | "latitude" | "longitude" | "altitude">,
) {
  ready((g) => {
    g.fly(place.latitude, place.longitude, place.altitude);
    $("#view-name").textContent = place.name.toUpperCase();
    $("#search-results").hidden = true;
    $("#search").blur();
  });
}
const discovery = $("#discovery");
try {
  discovery.hidden = sessionStorage.getItem("orbit.discoveryDismissed") === "true";
} catch {
  // Storage may be blocked; the card can still be dismissed for this page.
}
$("#dismiss-discovery").onclick = () => {
  discovery.hidden = true;
  $("#globe").focus({ preventScroll: true });
  try {
    sessionStorage.setItem("orbit.discoveryDismissed", "true");
  } catch {
    // Keep dismissal functional even when session storage is unavailable.
  }
};
$("#previous").onclick = () => selectCard(selected - 1);
$("#next").onclick = () => selectCard(selected + 1);
$("#destination").onclick = () => visit(places[selected]);
$("#surprise").onclick = () => {
  selectCard(selected + 1 + Math.floor(Math.random() * (places.length - 1)));
  visit(places[selected]);
};
const home = () =>
  ready((g) => {
    g.home();
    $("#view-name").textContent = "EARTH VIEW";
  });
$("#home").onclick = home;
$("#earth-view").onclick = home;
$("#zoom-in").onclick = () => ready((g) => g.zoom(0.5));
$("#zoom-out").onclick = () => ready((g) => g.zoom(2));
$("#closeup").onclick = () => ready((g) => g.closeup());
$("#north").onclick = () => ready((g) => g.north());
$("#fullscreen").onclick = async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch {
    notify("Fullscreen is not available in this browser.");
  }
};
const panels: { panelId: string; buttonId: string }[] = [
  { panelId: "layers-panel", buttonId: "layers" },
  { panelId: "sunlight-panel", buttonId: "dock-sunlight" },
  { panelId: "satellites-panel", buttonId: "dock-satellites" },
  { panelId: "eclipse-panel", buttonId: "dock-eclipse" },
  { panelId: "compare-panel", buttonId: "dock-compare" },
  { panelId: "spectral-panel", buttonId: "dock-spectral" },
];
function setOpenPanel(panelId: string | null) {
  for (const entry of panels) {
    const show = entry.panelId === panelId;
    $(`#${entry.panelId}`).hidden = !show;
    $(`#${entry.buttonId}`).setAttribute("aria-expanded", String(show));
    $(`#${entry.buttonId}`).classList.toggle("panel-open", show);
  }
}
function togglePanel(panelId: string) {
  const isHidden = $(`#${panelId}`).hidden;
  setOpenPanel(isHidden ? panelId : null);
}
$("#layers").onclick = () => togglePanel("layers-panel");
$("#close-layers").onclick = () => setOpenPanel(null);
$("#dock-sunlight").onclick = () => togglePanel("sunlight-panel");
$("#close-sunlight").onclick = () => setOpenPanel(null);
$("#dock-satellites").onclick = () => {
  const opening = $("#satellites-panel").hidden;
  togglePanel("satellites-panel");
  if (opening) {
    ready((g) => {
      if (!g.getSatelliteState().enabled) g.flyToSatellite();
    });
  }
};
$("#close-satellites").onclick = () => setOpenPanel(null);
$("#dock-eclipse").onclick = () => {
  const opening = $("#eclipse-panel").hidden;
  togglePanel("eclipse-panel");
  if (opening) {
    ready((g) => {
      if (!g.getEclipseState().activeEvent) g.selectEclipse("2027-aug-02");
    });
  }
};
$("#close-eclipse").onclick = () => setOpenPanel(null);
$("#dock-compare").onclick = () => togglePanel("compare-panel");
$("#close-compare").onclick = () => setOpenPanel(null);
$("#dock-spectral").onclick = () => {
  const opening = $("#spectral-panel").hidden;
  togglePanel("spectral-panel");
  if (opening) {
    ready((g) => {
      if (!g.getSpectralState().layer) g.setSpectralLayer("true-color");
    });
  }
};
$("#close-spectral").onclick = () => setOpenPanel(null);

const spectralDivider = $("#spectral-divider");
let draggingSplit = false;
spectralDivider.addEventListener("pointerdown", (event) => {
  event.stopPropagation();
  draggingSplit = true;
  spectralDivider.setPointerCapture(event.pointerId);
});
spectralDivider.addEventListener("pointermove", (event) => {
  if (!draggingSplit) return;
  const fraction = event.clientX / window.innerWidth;
  ready((g) => g.setSpectralSplitPosition(fraction));
});
for (const type of ["pointerup", "pointercancel"] as const) {
  spectralDivider.addEventListener(type, () => {
    draggingSplit = false;
  });
}
spectralDivider.addEventListener("keydown", (event) => {
  if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
  event.preventDefault();
  event.stopPropagation();
  ready((g) => {
    const delta = event.key === "ArrowRight" ? 0.03 : -0.03;
    g.setSpectralSplitPosition(g.getSpectralState().splitPosition + delta);
  });
});

function syncSpectralUI(state: SpectralHudState) {
  const active = state.layer;
  document
    .querySelectorAll<HTMLButtonElement>("[data-spectral]")
    .forEach((btn) => {
      btn.classList.toggle("selected", btn.dataset.spectral === active?.id);
    });
  $("#spectral-mode-split").classList.toggle("active", state.splitMode);
  $("#spectral-mode-full").classList.toggle("active", !state.splitMode);
  const dateSlider = $<HTMLInputElement>("#spectral-date-slider");
  dateSlider.max = String(Math.max(0, state.dates.length - 1));
  dateSlider.value = String(state.dateIndex);
  const currentIso = state.dates[state.dateIndex] ?? "";
  $("#spectral-date-label").textContent = currentIso
    ? formatShortDate(currentIso)
    : "—";
  $("#spectral-legend").textContent = active
    ? `${active.legend} (${currentIso})`
    : "Select a NASA GIBS Earth-observation layer to sweep across live satellite imagery.";

  const showDivider = Boolean(active && state.splitMode);
  spectralDivider.hidden = !showDivider;
  if (showDivider && active) {
    const pct = state.splitPosition * 100;
    spectralDivider.style.left = `${pct}%`;
    spectralDivider.setAttribute("aria-valuenow", String(Math.round(pct)));
    $("#spectral-right-tag").textContent =
      `${active.shortName} · ${formatShortDate(currentIso).toUpperCase()}`;
  }
  $("#dock-spectral").classList.toggle("feature-active", Boolean(active));
}

document.querySelectorAll<HTMLButtonElement>("[data-spectral]").forEach(
  (button) =>
    (button.onclick = () =>
      ready((g) => g.setSpectralLayer(button.dataset.spectral!))),
);
$("#spectral-mode-split").onclick = () =>
  ready((g) => g.setSpectralSplitMode(true));
$("#spectral-mode-full").onclick = () =>
  ready((g) => g.setSpectralSplitMode(false));
$("#spectral-clear").onclick = () => ready((g) => g.setSpectralLayer(null));
$<HTMLInputElement>("#spectral-date-slider").oninput = (event) => {
  const index = Number((event.target as HTMLInputElement).value);
  ready((g) => g.setSpectralDateIndex(index));
};

function syncCompareUI(state: CompareHudState) {
  const anti = state.antipode;
  $("#antipode-readout").hidden = !anti;
  $("#clear-antipode").hidden = !anti;
  const digBtn = $("#dig-antipode");
  digBtn.classList.toggle("active", Boolean(anti));
  digBtn.innerHTML = `${icon("arrow-down-up")} <span>${anti ? (state.atAntipode ? "Flip to Origin" : "Flip to Antipode") : "Dig to Antipode"}</span>`;
  if (anti) {
    $("#anti-coords").textContent =
      `${Math.abs(anti.antipode.latitude).toFixed(1)}° ${anti.antipode.latitude < 0 ? "S" : "N"}, ${Math.abs(anti.antipode.longitude).toFixed(1)}° ${anti.antipode.longitude < 0 ? "W" : "E"}`;
    $("#anti-chord").textContent =
      `${Math.round(anti.chordKm).toLocaleString("en-US")} km · ${anti.gravityFallMinutes}m fall`;
  }
  const followBtn = $("#scale-follow");
  followBtn.classList.toggle("active", state.followView);
  followBtn.innerHTML = `${icon("pin")} ${state.followView ? "Follow" : "Pinned"}`;
  document.querySelectorAll<HTMLButtonElement>("[data-shape]").forEach((btn) => {
    btn.classList.toggle("selected", btn.dataset.shape === state.shape?.id);
  });
  $("#dock-compare").classList.toggle(
    "feature-active",
    Boolean(anti || state.shape),
  );
  icons();
}

$("#dig-antipode").onclick = () =>
  ready((g) => {
    if (g.getCompareState().antipode) g.flipAntipode();
    else g.digAntipode();
  });
$("#clear-antipode").onclick = () => ready((g) => g.clearAntipode());
$("#scale-follow").onclick = () =>
  ready((g) => g.setScaleFollow(!g.getCompareState().followView));
document.querySelectorAll<HTMLButtonElement>("[data-shape]").forEach(
  (button) =>
    (button.onclick = () =>
      ready((g) => {
        const id = button.dataset.shape!;
        const current = g.getCompareState().shape?.id;
        g.setScaleShape(current === id ? null : id);
      })),
);

let lastEclipsePlayRendered: boolean | null = null;
function syncEclipseUI(state: EclipseHudState) {
  const active = state.activeEvent;
  document
    .querySelectorAll<HTMLButtonElement>("[data-eclipse]")
    .forEach((btn) => {
      btn.classList.toggle("selected", btn.dataset.eclipse === active?.id);
    });
  const slider = $<HTMLInputElement>("#eclipse-slider");
  slider.disabled = !active;
  if (active && document.activeElement !== slider) {
    slider.value = String(Math.round(state.progress * 1000));
  }
  const playBtn = $<HTMLButtonElement>("#eclipse-play");
  playBtn.disabled = !active;
  if (lastEclipsePlayRendered !== state.playing) {
    lastEclipsePlayRendered = state.playing;
    playBtn.classList.toggle("active", state.playing);
    playBtn.innerHTML = `${icon(state.playing ? "pause" : "play")} <span>${state.playing ? "Pause Shadow" : "Play Shadow"}</span>`;
    icons();
  }
  $("#eclipse-time").textContent = active && globe ? formatUtcTime(globe.getTime()) : "—";
  $("#eclipse-umbra").textContent = state.shadow
    ? `${Math.round(state.shadow.umbraRadiusKm)} km`
    : active
      ? "Off limb"
      : "—";
  $("#lunar-phase").textContent =
    `${state.lunar.phaseName} (${Math.round(state.lunar.illuminationPct)}%)`;
  $("#lunar-distance").textContent =
    `${Math.round(state.lunar.distanceKm).toLocaleString("en-US")} km`;
  $("#lunar-elongation").textContent = `${state.lunar.elongationDeg.toFixed(1)}°`;
  $("#dock-eclipse").classList.toggle("feature-active", Boolean(active));
}

document.querySelectorAll<HTMLButtonElement>("[data-eclipse]").forEach(
  (button) =>
    (button.onclick = () =>
      ready((g) => g.selectEclipse(button.dataset.eclipse!))),
);
$<HTMLInputElement>("#eclipse-slider").oninput = (event) => {
  const fraction = Number((event.target as HTMLInputElement).value) / 1000;
  ready((g) => g.setEclipseProgress(fraction));
};
$("#eclipse-play").onclick = () =>
  ready((g) => g.setEclipsePlaying(!g.getEclipseState().playing));
$("#eclipse-clear").onclick = () => ready((g) => g.clearEclipse());
$("#focus-moon").onclick = () => ready((g) => g.focusMoon());

let satFastForward = false;
let lastCupolaRendered: boolean | null = null;
function syncSatUI(state: SatelliteHudState) {
  $("#sat-enable-toggle").classList.toggle("selected", state.enabled);
  $("#sat-enable-toggle").setAttribute("aria-pressed", String(state.enabled));
  $("#sat-source-note").textContent = state.liveElements
    ? "Live CelesTrak GP · track & footprint"
    : "4 spacecraft · track & footprint";
  document.querySelectorAll<HTMLButtonElement>("[data-craft]").forEach((btn) => {
    btn.classList.toggle("selected", btn.dataset.craft === state.craftId);
  });
  const t = state.telemetry;
  $("#sat-alt").textContent = t ? `${Math.round(t.altitudeKm)} km` : "—";
  $("#sat-speed").textContent = t ? `${t.speedKmS.toFixed(2)} km/s` : "—";
  $("#sat-foot").textContent = t
    ? `${Math.round(t.footprintRadiusKm).toLocaleString("en-US")} km`
    : "—";
  $("#sat-light").textContent = t ? (t.sunlit ? "Sunlit" : "Eclipse") : "—";

  if (lastCupolaRendered !== state.cupola) {
    lastCupolaRendered = state.cupola;
    const btn = $("#sat-cupola");
    btn.classList.toggle("active", state.cupola);
    btn.innerHTML = `${icon("eye")} <span>${state.cupola ? "Exit Cupola" : "Board Cupola"}</span>`;
    icons();
  }
  const craft = CRAFTS.find((c) => c.id === state.craftId)!;
  $("#cupola-banner").hidden = !state.cupola;
  if (state.cupola && t) {
    $("#cupola-banner-text").textContent =
      `${craft.shortName} · ${Math.round(t.altitudeKm)} km · ${t.speedKmS.toFixed(2)} km/s · CUPOLA`;
  }
  $("#dock-satellites").classList.toggle("feature-active", state.enabled);
}

$("#sat-enable-toggle").onclick = () =>
  ready((g) => {
    const next = !g.getSatelliteState().enabled;
    g.setSatellitesEnabled(next);
    if (next) g.flyToSatellite();
  });
document.querySelectorAll<HTMLButtonElement>("[data-craft]").forEach(
  (button) =>
    (button.onclick = () =>
      ready((g) => g.selectSatellite(button.dataset.craft!))),
);
$("#sat-cupola").onclick = () =>
  ready((g) => g.setCupolaMode(!g.getSatelliteState().cupola));
$("#exit-cupola-banner").onclick = () => ready((g) => g.setCupolaMode(false));
$("#sat-fast").onclick = () =>
  ready((g) => {
    satFastForward = !satFastForward;
    $("#sat-fast").classList.toggle("active", satFastForward);
    if (satFastForward) {
      g.setTimeSpeed(20);
    } else {
      g.setTime(null);
    }
  });

let solarSpeed = 3600;
let solarPlaying = false;
let lastPlayRendered: boolean | null = null;
let lastDawnRendered: boolean | null = null;
function syncClockUI(state: ClockState) {
  solarPlaying = state.speed !== 0 && !state.live;
  $("#solar-time").textContent = formatUtcTime(state.time);
  $("#solar-date").textContent = formatUtcDate(state.time);
  const slider = $<HTMLInputElement>("#solar-slider");
  if (document.activeElement !== slider) {
    slider.value = String(utcMinutesOfDay(state.time));
  }
  const sun = subsolarPoint(state.time);
  $("#subsolar-readout").textContent =
    `${Math.abs(sun.latitude).toFixed(1)}° ${sun.latitude < 0 ? "S" : "N"} · ${Math.abs(sun.longitude).toFixed(1)}° ${sun.longitude < 0 ? "W" : "E"}`;
  $("#solar-live").classList.toggle("active", state.live);
  let needsIcons = false;
  if (lastPlayRendered !== solarPlaying) {
    lastPlayRendered = solarPlaying;
    const playBtn = $("#solar-play");
    playBtn.classList.toggle("active", solarPlaying);
    playBtn.innerHTML = `${icon(solarPlaying ? "pause" : "play")} <span>${solarPlaying ? "Pause" : "Play"}</span>`;
    needsIcons = true;
  }
  $("#night-lights-toggle").classList.toggle("selected", state.nightLights);
  $("#night-lights-toggle").setAttribute("aria-pressed", String(state.nightLights));
  if (lastDawnRendered !== state.chaseDawn) {
    lastDawnRendered = state.chaseDawn;
    const dawnBtn = $("#chase-dawn");
    dawnBtn.classList.toggle("active", state.chaseDawn);
    dawnBtn.innerHTML = `${icon("sunrise")} <span>${state.chaseDawn ? "Chasing the Dawn" : "Chase the Dawn"}</span>`;
    needsIcons = true;
  }
  $("#dock-sunlight").classList.toggle(
    "feature-active",
    !state.live || state.chaseDawn,
  );
  if (needsIcons) icons();
}

$<HTMLInputElement>("#solar-slider").oninput = (event) => {
  const minutes = Number((event.target as HTMLInputElement).value);
  ready((g) => {
    g.setTimeSpeed(0);
    g.setChaseDawn(false);
    g.setTime(setUtcMinutesOfDay(g.getTime(), minutes));
  });
};
$("#solar-play").onclick = () =>
  ready((g) => {
    if (solarPlaying) {
      g.setTimeSpeed(0);
      g.setChaseDawn(false);
    } else {
      g.setTimeSpeed(solarSpeed);
    }
  });
$("#solar-live").onclick = () => ready((g) => g.setTime(null));
document.querySelectorAll<HTMLButtonElement>("[data-speed]").forEach(
  (button) =>
    (button.onclick = () => {
      solarSpeed = Number(button.dataset.speed);
      document
        .querySelectorAll("[data-speed]")
        .forEach((el) => el.classList.toggle("active", el === button));
      ready((g) => {
        if (solarPlaying) g.setTimeSpeed(solarSpeed);
      });
    }),
);
document.querySelectorAll<HTMLButtonElement>("[data-season]").forEach(
  (button) =>
    (button.onclick = () =>
      ready((g) => {
        g.setTimeSpeed(0);
        g.setChaseDawn(false);
        g.setTime(JulianDate.fromIso8601(button.dataset.season!));
      })),
);
$("#night-lights-toggle").onclick = () =>
  ready((g) => g.setNightLights(!g.getClockState().nightLights));
$("#chase-dawn").onclick = () =>
  ready((g) => g.setChaseDawn(!g.getClockState().chaseDawn));
document.querySelectorAll<HTMLButtonElement>("[data-layer]").forEach(
  (button) =>
    (button.onclick = () =>
      ready((g) => {
        const layer = button.dataset.layer as "satellite" | "nasa";
        if (!g.setLayer(layer)) return;
        document.querySelectorAll("[data-layer]").forEach((el) => {
          el.classList.toggle("selected", el === button);
          el.setAttribute("aria-pressed", String(el === button));
        });
        $("#mode-name").textContent =
          layer === "nasa" ? "BLUE MARBLE" : "3D EXPLORER";
      })),
);

function showDialog(content: string) {
  $("#dialog-content").innerHTML = content;
  $<HTMLDialogElement>("#dialog").showModal();
  icons();
}
$("#close-dialog").onclick = () => $<HTMLDialogElement>("#dialog").close();
$("#dialog").onclick = (e) => {
  if (e.target === $("#dialog")) $<HTMLDialogElement>("#dialog").close();
};
const showSources = () =>
  showDialog(
    `<h2>One Earth.<br/><em>Many perspectives.</em></h2><p>Orbit brings our planet a little closer. A WebGL-powered globe, real satellite imagery, and the freedom to follow your curiosity.</p><div class="source-item"><strong>Satellite imagery</strong><p>Esri World Imagery, Vantor, Earthstar Geographics, and the GIS User Community. Resolution and capture dates vary by location. This is a composite, not a live feed.</p><a href="https://www.arcgis.com/home/item.html?id=10df2279f9684e4a9f6a7f08febac2a9" target="_blank" rel="noreferrer">Imagery & terms ${icon("arrow-up-right")}</a></div><div class="source-item"><strong>Open global &amp; daily imagery</strong><p>NASA GIBS / ESDIS Blue Marble, VIIRS Black Marble night lights, NOAA-20 daily reflectance, GHRSST sea surface temperature, MODIS chlorophyll, and GPM IMERG rainfall, with Natural Earth II as a local fallback.</p><a href="https://www.earthdata.nasa.gov/engage/open-data-services-software/earthdata-developer-portal/gibs-api" target="_blank" rel="noreferrer">NASA data sources ${icon("arrow-up-right")}</a></div><div class="source-item"><strong>Astronomical &amp; orbital data</strong><p>Cesium’s Tycho-2 sky map, analytical Sun/Moon ephemeris, and WGS84 ellipsoid power solar lighting, eclipse shadow cones, and geodesic footprints. Live spacecraft tracks refresh public NORAD GP elements from CelesTrak with bundled offline fallbacks. Destination photographs: Unsplash.</p></div><div class="dialog-sponsor"><img src="/spunky-tensor-logo.png" alt="" draggable="false"/><span>Brought to you by Spunky Tensor</span></div>`,
  );
$("#about").onclick = showSources;
$("#sources").onclick = showSources;
$("#help").onclick = () =>
  showDialog(
    `<h2>Follow your curiosity.</h2><p>There’s a whole world at your fingertips.</p><dl class="help-list"><dt>Move around Earth</dt><dd>Click and drag · one-finger drag</dd><dt>Zoom in or out</dt><dd>Scroll · pinch · + / − keys</dd><dt>Pan with your keyboard</dt><dd>Arrow keys when the globe is focused</dd><dt>Search a place</dt><dd>Press / · name or latitude, longitude</dd><dt>Back to the big picture</dt><dd>Press H · globe button</dd><dt>See a 1 km-wide area</dt><dd>Use the crosshair button</dd></dl><p class="layer-note">Higher-resolution tiles appear as they arrive. Detail varies by coverage and connection speed.</p>`,
  );
function explore() {
  showDialog(
    `<h2>The extraordinary<br/><em>is out there.</em></h2><p>Pick a place. Change your perspective.</p><div class="explore-grid">${places.map((p, i) => `<button data-place="${i}" class="explore-card"><img src="/images/${p.image}.jpg" alt="${p.name}"/><span><strong>${p.name}</strong><small>${p.region}</small></span>${icon("arrow-up-right")}</button>`).join("")}</div>`,
  );
  document.querySelectorAll<HTMLButtonElement>("[data-place]").forEach(
    (button) =>
      (button.onclick = () => {
        selectCard(Number(button.dataset.place));
        visit(places[selected]);
        $<HTMLDialogElement>("#dialog").close();
      }),
  );
}
$("#explore").onclick = explore;
$("#start").onclick = explore;

const search = $<HTMLInputElement>("#search");
let searchController: AbortController | undefined;
let searchVersion = 0;
function resultButton(label: string, detail: string, action: () => void) {
  const button = document.createElement("button");
  button.className = "search-result";
  button.innerHTML = `${icon("map-pin")}<span><strong></strong><small></small></span>${icon("arrow-up-right")}`;
  button.querySelector("strong")!.textContent = label;
  button.querySelector("small")!.textContent = detail;
  button.onclick = action;
  $("#search-results").append(button);
}
function localResults() {
  searchVersion++;
  searchController?.abort();
  const query = search.value.trim();
  $("#search-results").innerHTML =
    '<div class="eyebrow result-heading">GO SOMEWHERE</div>';
  $("#search-results").hidden = false;
  const coords = parseCoordinates(query);
  if (coords)
    resultButton(query, "Explore these coordinates", () =>
      visit({ name: query, ...coords, altitude: 10000 }),
    );
  else {
    const matches = places.filter((p) =>
      `${p.name} ${p.region}`.toLowerCase().includes(query.toLowerCase()),
    );
    matches.slice(0, 4).forEach((p) =>
      resultButton(p.name, p.region, () => {
        selectCard(places.indexOf(p));
        visit(p);
      }),
    );
    if (query)
      resultButton(
        `Search for “${query}”`,
        "Search worldwide · press Enter",
        () => void worldwideSearch(query),
      );
    else {
      const hint = document.createElement("p");
      hint.className = "search-note";
      hint.textContent = "Or enter coordinates, like 35.36, 138.73";
      $("#search-results").append(hint);
    }
  }
  icons();
}
async function worldwideSearch(query: string) {
  const coords = parseCoordinates(query);
  if (coords) {
    visit({ name: query, ...coords, altitude: 10000 });
    return;
  }
  if (/^[\s\d.,+-]+$/.test(query)) {
    $("#search-results").textContent =
      "Use latitude, longitude within ±90 and ±180.";
    return;
  }
  const version = ++searchVersion;
  searchController?.abort();
  searchController = new AbortController();
  $("#search-results").hidden = false;
  $("#search-results").textContent = "Finding your corner of the world…";
  try {
    // Explicit submission only: no autocomplete load against the public geocoder.
    const response = await fetch(
      `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(query)}&count=5&language=en&format=json`,
      { signal: searchController.signal },
    );
    if (!response.ok) throw new Error("Search unavailable");
    const data = await response.json();
    if (version !== searchVersion) return;
    $("#search-results").innerHTML = "";
    if (!data.results?.length) {
      $("#search-results").textContent =
        "No places found. Try a nearby city or coordinates.";
      return;
    }
    data.results.forEach(
      (p: {
        name: string;
        latitude: number;
        longitude: number;
        country?: string;
        admin1?: string;
      }) =>
        resultButton(
          p.name,
          [p.admin1, p.country].filter(Boolean).join(", "),
          () => visit({ ...p, altitude: 18000 }),
        ),
    );
    const credit = document.createElement("a");
    credit.className = "search-note";
    credit.href = "https://open-meteo.com/";
    credit.target = "_blank";
    credit.rel = "noreferrer";
    credit.textContent = "Geocoding by Open-Meteo · GeoNames";
    $("#search-results").append(credit);
    icons();
  } catch (error) {
    if (
      version === searchVersion &&
      !(error instanceof DOMException && error.name === "AbortError")
    )
      $("#search-results").textContent =
        "Search is temporarily unavailable. Try coordinates or a featured destination.";
  }
}
search.oninput = localResults;
search.onfocus = localResults;
$("#search-form").onsubmit = (event) => {
  event.preventDefault();
  if (search.value.trim()) void worldwideSearch(search.value.trim());
};
document.addEventListener("pointerdown", (event) => {
  if (!(event.target as HTMLElement).closest(".search-wrap")) {
    $("#search-results").hidden = true;
    searchVersion++;
    searchController?.abort();
  }
});
// Pinches over UI must not magnify the document. Canvas gestures are handled
// by the scene; scrollable panels retain ordinary one-finger scrolling.
document.addEventListener("wheel", (event) => {
  if (event.ctrlKey) event.preventDefault();
}, { passive: false });
for (const type of ["gesturestart", "gesturechange", "gestureend"]) {
  document.addEventListener(type, (event) => event.preventDefault(), { passive: false });
}
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    $("#search-results").hidden = true;
    setOpenPanel(null);
    ready((g) => {
      if (g.getSatelliteState().cupola) g.setCupolaMode(false);
    });
    search.blur();
  }
  if ((event.ctrlKey || event.metaKey) && ["+", "=", "-"].includes(event.key)) {
    event.preventDefault();
  }
  if (
    (event.target as HTMLElement).matches("input, textarea") ||
    $<HTMLDialogElement>("#dialog").open
  )
    return;
  if (event.key === "/") {
    event.preventDefault();
    search.focus({ preventScroll: true });
  }
  if (event.key.toLowerCase() === "h") home();
  if (event.key === "+" || event.key === "=") {
    event.preventDefault();
    ready((g) => g.zoom(0.5));
  }
  if (event.key === "-") {
    event.preventDefault();
    ready((g) => g.zoom(2));
  }
  if (
    event.key.startsWith("Arrow") &&
    (event.target as HTMLElement).closest("#globe")
  ) {
    event.preventDefault();
    ready((g) => {
      const v = g.getView();
      const step = Math.max(0.0002, Math.min(15, (v.altitude / 6371000) * 12));
      g.fly(
        Math.max(
          -89.999,
          Math.min(
            89.999,
            v.latitude +
              (event.key === "ArrowUp"
                ? step
                : event.key === "ArrowDown"
                  ? -step
                  : 0),
          ),
        ),
        ((v.longitude +
          (event.key === "ArrowRight"
            ? step
            : event.key === "ArrowLeft"
              ? -step
              : 0) +
          540) %
          360) -
          180,
        v.altitude,
        0.25,
      );
    });
  }
});

createGlobe(
  (view) => {
    $("#latitude").textContent = formatCoordinate(view.latitude, true);
    $("#longitude").textContent = formatCoordinate(view.longitude, false);
    currentAltitude = view.altitude;
    updateAltitude();
    $("#scale-label").textContent =
      view.width && view.altitude < 5000000
        ? `VIEW ${formatDistance(view.width)}`
        : "GLOBAL VIEW";
    $("#discovery").classList.toggle("compact", view.altitude < 500000);
    $("#north svg").style.transform = `rotate(${-view.heading}deg)`;
  },
  notify,
  syncClockUI,
  syncSatUI,
  syncEclipseUI,
  syncCompareUI,
  syncSpectralUI,
)
  .then((value) => {
    globe = value;
    $("#globe").dataset.ready = "true";
  })
  .catch((error) => {
    console.error(error);
    notify(
      "Orbit needs WebGL. Enable browser hardware acceleration and reload to try again.",
    );
  });
