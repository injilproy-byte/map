/* ============================================================================
   The Philippines — Interactive Physical-Administrative Atlas (map.js)
   ----------------------------------------------------------------------------
   Written for readability (no build step, no framework, Leaflet + TopoJSON).
   Sections:
     1.  CONFIG — all URLs, bounds, zoom thresholds, colors, and timings
     2.  Reference Data — real water/island labels & major cities (no fake polygons)
     3.  Application State & DOM References
     4.  Utility Helpers (escapeHtml, debounce, PSGC normalization, errors)
     5.  Map Initialization (Leaflet, base maps, locator inset, atlas overlays)
     6.  Lazy Boundary Loader (regions -> provinces -> cities -> barangays)
     7.  Rendering, Hover/Click Popups, Highlighting & Breadcrumbs
     8.  Search & Autocomplete (local + optional puroks.json + Photon + Nominatim)
     9.  UI Controls & Event Wiring
     10. Startup Sequence
   ============================================================================ */

"use strict";

/* ============================================================================
   1. CONFIG — Change settings here without touching the logic below
   ============================================================================ */
const CONFIG = {
  // Initial view and hard pan limits around the Philippines
  MAP: {
    DEFAULT_CENTER: [12.8797, 121.7740],
    DEFAULT_ZOOM: 6,
    MIN_ZOOM: 5,
    MAX_ZOOM: 19,
    FIT_BOUNDS: [
      [4.4, 116.5],  // Southwest (Tawi-Tawi / Balabac)
      [21.3, 126.9]  // Northeast (Batanes / east of Mindanao)
    ],
    MAX_BOUNDS: [
      [2.5, 112.5],
      [23.0, 130.5]
    ],
    LOCATOR_CENTER: [13.0, 122.0],
    LOCATOR_ZOOM: 2
  },

  // Zoom thresholds controlling which administrative level is visible
  ZOOM_LEVELS: {
    PROVINCE_MIN: 7,   // Zoom 7-8:  Provinces / NCR Districts
    MUNICITY_MIN: 9,   // Zoom 9-11: Cities / Municipalities
    BARANGAY_MIN: 12,  // Zoom 12+:  Barangays / Sub-municipalities
    MEDRES_MIN: 9      // Switch from lowres (0.001) to medres (0.01) at zoom 9+
  },

  // Tile servers (all free for light interactive web display; keep attributions!)
  TILES: {
    osm: {
      name: "OpenStreetMap Standard",
      url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
      maxZoom: 19,
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors'
    },
    terrain: {
      name: "OpenTopoMap (Relief)",
      url: "https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png",
      subdomains: "abc",
      maxZoom: 17,
      attribution:
        'Map data: &copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OSM</a> contributors, SRTM | Style: &copy; <a href="https://opentopomap.org" target="_blank" rel="noopener noreferrer">OpenTopoMap</a> (<a href="https://creativecommons.org/licenses/by-sa/3.0/" target="_blank" rel="noopener noreferrer">CC-BY-SA</a>)'
    },
    satellite: {
      name: "Esri World Imagery",
      url: "https://services.arcgisonline.com/arcgis/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
      maxZoom: 19,
      attribution:
        'Tiles &copy; Esri &mdash; Source: Esri, i-cubed, USDA, USGS, AEX, GeoEye, Getmapping, Aerogrid, IGN, IGP, UPR-EGP, and the GIS User Community'
    }
  },

  // Philippine administrative boundary TopoJSON CDN sources (MIT License)
  // Built from PSA PSGC + NAMRIA / UN OCHA COD-AB (CC BY-IGO)
  DATA: {
    BASE_URLS: [
      "https://cdn.jsdelivr.net/gh/faeldon/philippines-json-maps@master/latest/topojson",
      "https://raw.githubusercontent.com/faeldon/philippines-json-maps/master/latest/topojson"
    ],
    // Ordered candidates for the top-level regions file inside latest/topojson/
    REGION_CANDIDATES: [
      "country/lowres/country.topo.0.001.json",
      "country/lowres/regions.topo.0.001.json",
      "regions/lowres/regions.topo.0.001.json"
    ],
    // File templates per level: {resFolder} is "lowres" or "medres", {res} is "0.001" or "0.01"
    PATH_TEMPLATES: {
      province: "regions/{resFolder}/provdists-region-{code}.topo.{res}.json",
      municity: "provdists/{resFolder}/municities-provdist-{code}.topo.{res}.json",
      barangay: "municities/{resFolder}/bgysubmuns-municity-{code}.topo.{res}.json"
    },
    // Optional user-supplied local purok points file (app skips silently if missing).
    // Expected JSON format:
    // [
    //   {
    //     "name": "Purok 3",
    //     "barangay": "Poblacion",
    //     "city": "Santo Tomas",
    //     "province": "La Union",     // optional
    //     "lat": 16.2836,
    //     "lng": 120.3821
    //   }
    // ]
    PUROKS_FILE: "./puroks.json",
    REQUEST_TIMEOUT_MS: 12000
  },

  // Lazy-loading safety caps so wide zoomed views stay fast
  LAZY_LOAD: {
    MAX_REGION_FILES_PER_PAN: 18,
    MAX_PROVINCE_FILES_PER_PAN: 12,
    MAX_BARANGAY_FILES_PER_PAN: 6,
    BOUNDS_PAD_RATIO: 0.15,
    DEBOUNCE_MS: 180
  },

  // Geocoding / search endpoints & OSM policy compliance settings
  SEARCH: {
    // Photon (komoot): OSM-based search-as-you-type autocomplete (fair use)
    PHOTON_URL: "https://photon.komoot.io/api/",
    // Nominatim: ONLY called on explicit Enter / Go submit (no keystroke autocomplete!)
    NOMINATIM_URL: "https://nominatim.openstreetmap.org/search",
    COUNTRY_CODE: "ph",
    PH_BBOX: "116.0,4.2,127.5,21.6",
    DEBOUNCE_MS: 600,          // >= 500 ms debounce
    MIN_QUERY_LENGTH: 3,
    MIN_INTERVAL_MS: 1100,     // Max 1 request per second per endpoint
    MAX_SUGGESTIONS: 10
  },

  // Classic hypsometric / cartographic colors matching the 3 reference maps
  STYLES: {
    // Soft palette rotated gently across regions so neighbors are distinguishable
    REGION_FILLS: [
      "#c9deab", "#e6ddb0", "#d4e3bc", "#f0dfa8", "#c2d9b0", "#e7c99f"
    ],
    REGION_BORDER: "#273245",
    PROVINCE_BORDER: "#3a5a40",
    MUNICITY_BORDER: "#7f4f24",
    BARANGAY_BORDER: "#a61c1c",
    HIGHLIGHT_STROKE: "#a61c1c",
    HIGHLIGHT_FILL: "#d99b6a",
    HOVER_FILL: "#dfb361"
  }
};

/* ============================================================================
   2. REFERENCE LABELS & CITIES (real coordinates — NO hand-drawn polygons)
   ============================================================================ */
const ISLAND_LABELS = [
  { name: "LUZON", lat: 16.05, lng: 121.05, size: 18 },
  { name: "VISAYAS", lat: 10.65, lng: 123.65, size: 14 },
  { name: "MINDANAO", lat: 7.75, lng: 124.75, size: 17 }
];

const WATER_LABELS = [
  { name: "West Philippine Sea\n(South China Sea)", lat: 15.2, lng: 117.7, kind: "major" },
  { name: "Philippine Sea", lat: 15.6, lng: 124.8, kind: "major" },
  { name: "Sulu Sea", lat: 9.0, lng: 120.2, kind: "major" },
  { name: "Celebes Sea", lat: 4.9, lng: 122.9, kind: "major" },
  { name: "Luzon Strait", lat: 20.15, lng: 120.75, kind: "minor" },
  { name: "Babuyan Channel", lat: 18.65, lng: 121.65, kind: "minor" },
  { name: "Balintang Channel", lat: 19.72, lng: 121.85, kind: "minor" },
  { name: "Lingayen Gulf", lat: 16.25, lng: 120.08, kind: "minor" },
  { name: "Lamon Bay", lat: 14.3, lng: 122.15, kind: "minor" },
  { name: "Mindoro Strait", lat: 12.6, lng: 120.4, kind: "minor" },
  { name: "Sibuyan Sea", lat: 12.85, lng: 122.55, kind: "minor" },
  { name: "Visayan Sea", lat: 11.45, lng: 123.65, kind: "minor" },
  { name: "Bohol Sea\n(Mindanao Sea)", lat: 9.3, lng: 124.25, kind: "minor" },
  { name: "Leyte Gulf", lat: 10.95, lng: 125.45, kind: "minor" },
  { name: "Balabac Strait", lat: 7.55, lng: 117.05, kind: "minor" },
  { name: "Moro Gulf", lat: 6.95, lng: 123.2, kind: "minor" },
  { name: "Davao Gulf", lat: 6.65, lng: 125.75, kind: "minor" },
  { name: "Philippine Trench", lat: 10.5, lng: 126.7, kind: "trench" }
];

// Major cities appearing on your 3 reference maps (official WGS84 coordinates)
const REFERENCE_CITIES = [
  { name: "Manila", province: "Metro Manila", region: "NCR", lat: 14.5995, lng: 120.9842, capital: true },
  { name: "Laoag City", province: "Ilocos Norte", region: "Region I", lat: 18.1960, lng: 120.5927 },
  { name: "Vigan City", province: "Ilocos Sur", region: "Region I", lat: 17.5747, lng: 120.3869 },
  { name: "Tuguegarao City", province: "Cagayan", region: "Region II", lat: 17.6132, lng: 121.7270 },
  { name: "Baguio City", province: "Benguet", region: "CAR", lat: 16.4023, lng: 120.5960 },
  { name: "Legazpi City", province: "Albay", region: "Region V", lat: 13.1391, lng: 123.7438 },
  { name: "Puerto Princesa City", province: "Palawan", region: "MIMAROPA", lat: 9.7392, lng: 118.7353 },
  { name: "Iloilo City", province: "Iloilo", region: "Region VI", lat: 10.7202, lng: 122.5621 },
  { name: "Bacolod City", province: "Negros Occidental", region: "NIR / Region VI", lat: 10.6765, lng: 122.9509 },
  { name: "Cebu City", province: "Cebu", region: "Region VII", lat: 10.3157, lng: 123.8854 },
  { name: "Dumaguete City", province: "Negros Oriental", region: "NIR / Region VII", lat: 9.3068, lng: 123.3054 },
  { name: "Tacloban City", province: "Leyte", region: "Region VIII", lat: 11.2440, lng: 125.0038 },
  { name: "Cagayan de Oro City", province: "Misamis Oriental", region: "Region X", lat: 8.4542, lng: 124.6319 },
  { name: "Iligan City", province: "Lanao del Norte", region: "Region X", lat: 8.2280, lng: 124.2452 },
  { name: "Zamboanga City", province: "Zamboanga del Sur", region: "Region IX", lat: 6.9214, lng: 122.0790 },
  { name: "Davao City", province: "Davao del Sur", region: "Region XI", lat: 7.1907, lng: 125.4553 },
  { name: "General Santos City", province: "South Cotabato", region: "Region XII", lat: 6.1164, lng: 125.1716 }
];

/* ============================================================================
   3. APPLICATION STATE & DOM REFERENCES
   ============================================================================ */
const state = {
  map: null,
  locatorMap: null,
  locatorRect: null,
  baseLayers: {},
  currentBaseMap: "osm",

  // Overlay layer groups
  layers: {
    regions: null,
    provinces: null,
    municities: null,
    barangays: null,
    boundariesRoot: null,
    graticule: null,
    labels: null,
    cities: null,
    puroks: null,
    searchMarker: null
  },

  // In-memory cache of fetched GeoJSON FeatureCollections: key -> GeoJSON
  geojsonCache: new Map(),
  // Tracks which parent PSGC + resolution files are already added to the map
  renderedKeys: new Set(),
  // Deduplicates concurrent fetches for the same key: key -> Promise
  inFlight: new Map(),
  // Tracks active abort controller for lazy loading
  lazyAbort: null,
  lazyTimer: null,
  workingBaseUrl: CONFIG.DATA.BASE_URLS[0],

  // Administrative hierarchy metadata built progressively from loaded polygons
  regionsIndex: new Map(),     // psgc -> { psgc, name, bounds, layer }
  provincesIndex: new Map(),   // psgc -> { psgc, name, regionPsgc, regionName, bounds, layer }
  municitiesIndex: new Map(),  // psgc -> { psgc, name, provincePsgc, provinceName, regionPsgc, regionName, bounds, layer }
  barangaysIndex: new Map(),   // psgc -> { psgc, name, municityPsgc, ... }

  // Custom local puroks from ./puroks.json
  localPuroks: [],

  // Active selection / highlight state
  selectedLayer: null,
  selectedMeta: null,
  lastActiveLevel: "region",

  // Search state & API rate limiting timestamps
  searchDebounceTimer: null,
  searchAbort: null,
  lastPhotonTime: 0,
  lastNominatimTime: 0,
  suggestions: [],
  activeSuggestionIndex: -1,
  lastFailedRetryFn: null,
  activeFetchCount: 0
};

// Cached DOM elements
const dom = {};
function cacheDomElements() {
  const ids = [
    "map", "locator-map", "locator-inset", "locator-toggle",
    "sidebar-toggle", "sidebar-close", "sidebar-backdrop", "atlas-sidebar",
    "search-form", "search-input", "search-clear", "search-submit", "search-suggestions",
    "breadcrumb", "active-level-label", "region-count-label", "regions-meta",
    "region-list", "selected-info",
    "toggle-boundaries", "toggle-graticule", "toggle-labels", "toggle-cities", "toggle-puroks",
    "legend-toggle", "legend-panel",
    "status-banner", "status-banner-text", "status-retry-btn", "status-close-btn",
    "loading-indicator", "loading-text",
    "coords-display",
    "btn-zoom-in", "btn-zoom-out", "btn-reset-view",
    "vintage-warning"
  ];
  for (const id of ids) {
    dom[id] = document.getElementById(id);
  }
}

/* ============================================================================
   4. UTILITY HELPERS
   ============================================================================ */

/** Escape untrusted text before inserting into HTML strings (prevents XSS). */
function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Read the first non-empty property matching any candidate key (handles casing differences). */
function getProp(props, ...keys) {
  if (!props) return "";
  for (const key of keys) {
    const val = props[key];
    if (val !== undefined && val !== null && String(val).trim() !== "") {
      return val;
    }
  }
  return "";
}

/** Return unique PSGC string candidates (faeldon uses integer strings without leading zero). */
function getPsgcCandidates(rawCode) {
  const clean = String(rawCode ?? "").trim();
  if (!clean) return [];
  const digitsOnly = clean.replace(/\D/g, "");
  const list = [];
  if (digitsOnly) {
    const parsed = parseInt(digitsOnly, 10);
    if (!Number.isNaN(parsed)) list.push(String(parsed));
    list.push(digitsOnly);
    if (digitsOnly.length < 10) list.push(digitsOnly.padStart(10, "0"));
  } else {
    list.push(clean);
  }
  return [...new Set(list)];
}

/** Normalize a place name for fuzzy comparison ("City of Cebu" / "Brgy. Poblacion"). */
function normalizePlaceName(name) {
  return String(name ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "") // strip accents like ñ -> n
    .replace(/\b(barangay|brgy\.?|bgy\.?|city of|municipality of|province of|region|purok)\b/g, " ")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Format latitude/longitude cleanly with N/E indicators. */
function formatCoords(lat, lng) {
  const ns = lat >= 0 ? "N" : "S";
  const ew = lng >= 0 ? "E" : "W";
  return `${Math.abs(lat).toFixed(4)}° ${ns}, ${Math.abs(lng).toFixed(4)}° ${ew}`;
}

/** Convert a TopoJSON object into a GeoJSON FeatureCollection via topojson-client. */
function topoToGeoJson(rawData, preferredHints = []) {
  if (!rawData) throw new Error("Empty map data received.");
  if (rawData.type === "FeatureCollection") return rawData;
  if (rawData.type === "Feature") {
    return { type: "FeatureCollection", features: [rawData] };
  }
  if (rawData.type === "Topology" && rawData.objects) {
    if (typeof window.topojson === "undefined") {
      throw new Error("TopoJSON decoder library failed to load from CDN.");
    }
    const keys = Object.keys(rawData.objects);
    if (keys.length === 0) throw new Error("TopoJSON contains no geometry objects.");

    // Prefer an object whose name matches the requested level, otherwise pick the first
    let chosenKey = keys[0];
    for (const hint of preferredHints) {
      const match = keys.find((k) => k.toLowerCase().includes(hint));
      if (match) {
        chosenKey = match;
        break;
      }
    }
    return window.topojson.feature(rawData, rawData.objects[chosenKey]);
  }
  throw new Error("Unsupported boundary file format.");
}

/** Fetch JSON with timeout and optional abort signal. */
async function fetchJsonWithTimeout(url, externalSignal) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), CONFIG.DATA.REQUEST_TIMEOUT_MS);

  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      clearTimeout(timeoutId);
      throw new DOMException("Aborted", "AbortError");
    }
    externalSignal.addEventListener("abort", onExternalAbort, { once: true });
  }

  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) {
      const err = new Error(`HTTP ${response.status} (${response.statusText})`);
      err.status = response.status;
      throw err;
    }
    return await response.json();
  } finally {
    clearTimeout(timeoutId);
    if (externalSignal) {
      externalSignal.removeEventListener("abort", onExternalAbort);
    }
  }
}

/** Wait helper used for rate-limiting Photon & Nominatim calls. */
function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Show / hide the loading indicator pill. */
function setLoading(isAdding, labelText) {
  state.activeFetchCount = Math.max(0, state.activeFetchCount + (isAdding ? 1 : -1));
  if (state.activeFetchCount > 0) {
    dom["loading-indicator"].hidden = false;
    if (labelText) dom["loading-text"].textContent = labelText;
  } else {
    dom["loading-indicator"].hidden = true;
  }
}

/** Show a user-facing banner message (info, warning, or error) with optional retry button. */
function showBanner(message, type = "warning", retryFn = null) {
  const banner = dom["status-banner"];
  banner.classList.remove("is-error", "is-info");
  if (type === "error") banner.classList.add("is-error");
  if (type === "info") banner.classList.add("is-info");

  dom["status-banner-text"].textContent = message;
  state.lastFailedRetryFn = retryFn;
  dom["status-retry-btn"].hidden = typeof retryFn !== "function";
  banner.hidden = false;
}

function hideBanner() {
  dom["status-banner"].hidden = true;
  state.lastFailedRetryFn = null;
}

/** Determine which administrative level matches the current zoom level. */
function getLevelForZoom(zoom) {
  if (zoom >= CONFIG.ZOOM_LEVELS.BARANGAY_MIN) return "barangay";
  if (zoom >= CONFIG.ZOOM_LEVELS.MUNICITY_MIN) return "municity";
  if (zoom >= CONFIG.ZOOM_LEVELS.PROVINCE_MIN) return "province";
  return "region";
}

/** Determine target resolution ("lowres" vs "medres") based on zoom. */
function getResolutionForZoom(zoom) {
  if (zoom >= CONFIG.ZOOM_LEVELS.MEDRES_MIN) {
    return { folder: "medres", suffix: "0.01" };
  }
  return { folder: "lowres", suffix: "0.001" };
}

/** Human-readable label for each administrative level. */
function formatLevelLabel(level) {
  const labels = {
    country: "Country",
    region: "Region",
    province: "Province / District",
    municity: "City / Municipality",
    barangay: "Barangay / Sub-municipality",
    purok: "Purok"
  };
  return labels[level] || level;
}

/** Distance squared between two LatLng points (fast sort key for lazy-load priority). */
function distSq(a, b) {
  const dLat = a.lat - b.lat;
  const dLng = a.lng - b.lng;
  return dLat * dLat + dLng * dLng;
}

/** Friendly offline/network check. */
function isOffline() {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}

/* ============================================================================
   5. MAP INITIALIZATION (Leaflet, Base Maps, Locator Inset, Atlas Overlays)
   ============================================================================ */
function initMap() {
  if (typeof window.L === "undefined") {
    showBanner(
      "Leaflet failed to load from the CDN. Check your internet connection and reload the page.",
      "error",
      () => window.location.reload()
    );
    throw new Error("Leaflet library not loaded.");
  }

  // Create main map with Canvas renderer so dense barangay polygons stay fast on mobile
  state.map = L.map("map", {
    center: CONFIG.MAP.DEFAULT_CENTER,
    zoom: CONFIG.MAP.DEFAULT_ZOOM,
    minZoom: CONFIG.MAP.MIN_ZOOM,
    maxZoom: CONFIG.MAP.MAX_ZOOM,
    maxBounds: CONFIG.MAP.MAX_BOUNDS,
    maxBoundsViscosity: 1.0,
    preferCanvas: true,
    zoomControl: false,       // We use custom atlas-styled HUD buttons
    worldCopyJump: false,
    wheelPxPerZoomLevel: 90
  });

  // Dedicated pane ordering keeps atlas labels & pins crisp above boundary fills
  state.map.createPane("boundariesPane").style.zIndex = 360;
  state.map.createPane("graticulePane").style.zIndex = 320;
  state.map.createPane("waterLabelsPane").style.zIndex = 410;
  state.map.createPane("citiesPane").style.zIndex = 460;
  state.map.createPane("markersPane").style.zIndex = 500;

  // Create base tile layers
  Object.entries(CONFIG.TILES).forEach(([key, cfg]) => {
    const opts = {
      maxZoom: cfg.maxZoom,
      attribution: cfg.attribution,
      crossOrigin: true
    };
    if (cfg.subdomains) opts.subdomains = cfg.subdomains;
    state.baseLayers[key] = L.tileLayer(cfg.url, opts);
  });

  // Start with OpenStreetMap Standard
  state.baseLayers.osm.addTo(state.map);
  const tilePane = state.map.getPane("tilePane");
  if (tilePane) tilePane.classList.add("atlas-tint-osm");

  // Add dual metric/imperial scale control (styled in map.css like the reference maps)
  L.control.scale({ position: "bottomleft", imperial: true, metric: true, maxWidth: 140 }).addTo(state.map);

  // Create overlay layer groups
  state.layers.regions = L.layerGroup();
  state.layers.provinces = L.layerGroup();
  state.layers.municities = L.layerGroup();
  state.layers.barangays = L.layerGroup();
  state.layers.boundariesRoot = L.layerGroup([
    state.layers.regions,
    state.layers.provinces,
    state.layers.municities,
    state.layers.barangays
  ]).addTo(state.map);

  state.layers.graticule = L.layerGroup().addTo(state.map);
  state.layers.labels = L.layerGroup().addTo(state.map);
  state.layers.cities = L.layerGroup().addTo(state.map);
  state.layers.puroks = L.layerGroup().addTo(state.map);
  state.layers.searchMarker = L.layerGroup().addTo(state.map);

  // Fit cleanly to the Philippine archipelago
  state.map.fitBounds(CONFIG.MAP.FIT_BOUNDS, { padding: [16, 16] });

  // Build static cartographic layers (real coordinates only)
  buildGraticuleLayer();
  buildLabelsLayer();
  buildReferenceCitiesLayer();

  // Initialize Western Pacific regional locator inset (desktop)
  initLocatorInset();

  // Track cursor coordinates in the bottom-left readout
  state.map.on("mousemove", (e) => {
    const z = state.map.getZoom();
    dom["coords-display"].textContent = `${formatCoords(e.latlng.lat, e.latlng.lng)} • Zoom ${z}`;
  });

  state.map.on("zoomend moveend", () => {
    updateLocatorRect();
    const center = state.map.getCenter();
    dom["coords-display"].textContent = `${formatCoords(center.lat, center.lng)} • Zoom ${state.map.getZoom()}`;
    scheduleLazyLoad();
  });

  // Tile load error hint (throttled so a flaky connection doesn't spam)
  let tileErrorShown = false;
  Object.values(state.baseLayers).forEach((layer) => {
    layer.on("tileerror", () => {
      if (isOffline()) {
        showBanner("You appear to be offline. Map tiles and new boundaries cannot load right now.", "error");
      } else if (!tileErrorShown) {
        tileErrorShown = true;
        showBanner("Some base map tiles failed to load. Check your connection or try another base map.", "warning");
      }
    });
  });
}

/** Build a real Leaflet mini overview map echoing the NatGeo/Ranally regional inset. */
function initLocatorInset() {
  try {
    if (!dom["locator-map"] || window.innerWidth <= 860) return;

    state.locatorMap = L.map("locator-map", {
      center: CONFIG.MAP.LOCATOR_CENTER,
      zoom: CONFIG.MAP.LOCATOR_ZOOM,
      zoomControl: false,
      attributionControl: false,
      dragging: false,
      scrollWheelZoom: false,
      doubleClickZoom: false,
      boxZoom: false,
      keyboard: false,
      touchZoom: false
    });

    L.tileLayer(CONFIG.TILES.osm.url, { maxZoom: 5 }).addTo(state.locatorMap);

    state.locatorRect = L.rectangle(state.map.getBounds(), {
      color: "#a61c1c",
      weight: 2,
      fillColor: "#a61c1c",
      fillOpacity: 0.14
    }).addTo(state.locatorMap);
  } catch (err) {
    // Non-critical visual inset; hide gracefully if it cannot initialize
    if (dom["locator-inset"]) dom["locator-inset"].style.display = "none";
  }
}

function updateLocatorRect() {
  if (!state.locatorMap || !state.locatorRect) return;
  const bounds = state.map.getBounds();
  state.locatorRect.setBounds(bounds);
}

/** Draw subtle lat/lon graticule lines (matching the 5°N–20°N / 118°E–126°E grid). */
function buildGraticuleLayer() {
  const lineStyle = {
    color: "#3e6d94",
    weight: 0.6,
    opacity: 0.35,
    dashArray: "3 4",
    interactive: false,
    pane: "graticulePane"
  };

  for (let lat = 4; lat <= 22; lat += 2) {
    L.polyline([[lat, 114], [lat, 129]], lineStyle).addTo(state.layers.graticule);
    if (lat % 5 === 0 || lat === 20) {
      L.marker([lat, 116.5], {
        interactive: false,
        pane: "graticulePane",
        icon: L.divIcon({
          className: "graticule-label",
          html: `${lat}&deg;N`,
          iconSize: [32, 14],
          iconAnchor: [16, 7]
        })
      }).addTo(state.layers.graticule);
    }
  }

  for (let lng = 116; lng <= 128; lng += 2) {
    L.polyline([[3, lng], [22.5, lng]], lineStyle).addTo(state.layers.graticule);
    if (lng % 2 === 0 && (lng === 118 || lng === 120 || lng === 122 || lng === 124 || lng === 126)) {
      L.marker([21.1, lng], {
        interactive: false,
        pane: "graticulePane",
        icon: L.divIcon({
          className: "graticule-label",
          html: `${lng}&deg;E`,
          iconSize: [34, 14],
          iconAnchor: [17, 7]
        })
      }).addTo(state.layers.graticule);
    }
  }
}

/** Add italicized slate-blue sea/trench labels & major island group labels. */
function buildLabelsLayer() {
  for (const item of WATER_LABELS) {
    const html = escapeHtml(item.name).replace(/\n/g, "<br/>");
    L.marker([item.lat, item.lng], {
      interactive: false,
      pane: "waterLabelsPane",
      icon: L.divIcon({
        className: `water-label ${item.kind}`,
        html,
        iconSize: [140, 26],
        iconAnchor: [70, 13]
      })
    }).addTo(state.layers.labels);
  }

  for (const isl of ISLAND_LABELS) {
    L.marker([isl.lat, isl.lng], {
      interactive: false,
      pane: "waterLabelsPane",
      icon: L.divIcon({
        className: "island-label",
        html: `<span style="font-size:${isl.size}px">${escapeHtml(isl.name)}</span>`,
        iconSize: [110, 24],
        iconAnchor: [55, 12]
      })
    }).addTo(state.layers.labels);
  }
}

/** Add red square markers for major cities (clickable to jump straight in). */
function buildReferenceCitiesLayer() {
  for (const city of REFERENCE_CITIES) {
    const capClass = city.capital ? "is-capital" : "";
    const marker = L.marker([city.lat, city.lng], {
      pane: "citiesPane",
      title: city.name,
      icon: L.divIcon({
        className: "",
        html: `<div class="city-dot-wrap"><span class="city-square ${capClass}"></span><span class="city-text ${capClass}">${escapeHtml(city.name)}</span></div>`,
        iconSize: [110, 16],
        iconAnchor: [5, 8]
      })
    });

    marker.on("click", () => {
      const meta = {
        name: city.name,
        level: city.capital ? "National Capital" : "Major Reference City",
        parentChain: [city.region, city.province, city.name].filter(Boolean),
        lat: city.lat,
        lng: city.lng,
        note: "Reference city marker from atlas overlay. Zoom in to inspect official municipal/city polygon boundaries."
      };
      showFeaturePopup(meta, L.latLng(city.lat, city.lng));
      updateSidebarInfo(meta);
      updateBreadcrumb(meta);
      state.map.flyTo([city.lat, city.lng], Math.max(state.map.getZoom(), 9), { duration: 0.7 });
    });

    marker.addTo(state.layers.cities);
  }
}

/* ============================================================================
   6. LAZY BOUNDARY LOADER
      - Fetches TopoJSON files ONLY for areas intersecting the current viewport.
      - Uses lowres (0.001) at zoom 5-8 and medres (0.01) at zoom 9+ (falls back
        to lowres if a medres file is unavailable).
      - Caches every converted GeoJSON in memory so panning back is instant.
   ============================================================================ */

/** Load JSON from the CDN base URLs, falling back to raw GitHub on failure. */
async function fetchBoundaryTopoJson(relativePaths, signal) {
  const orderedBases = [
    state.workingBaseUrl,
    ...CONFIG.DATA.BASE_URLS.filter((b) => b !== state.workingBaseUrl)
  ];

  let lastError = null;
  for (const base of orderedBases) {
    for (const rel of relativePaths) {
      const url = `${base}/${rel}`;
      try {
        const data = await fetchJsonWithTimeout(url, signal);
        state.workingBaseUrl = base;
        return { data, url };
      } catch (err) {
        if (err.name === "AbortError") throw err;
        lastError = err;
        // 404 simply means try next candidate path/mirror
      }
    }
  }
  throw lastError || new Error("Unable to fetch boundary data.");
}

/** Build candidate relative paths for a child file given parent PSGC & resolution. */
function buildChildCandidates(level, rawPsgc, res) {
  const template = CONFIG.DATA.PATH_TEMPLATES[level];
  const codes = getPsgcCandidates(rawPsgc);
  const paths = [];
  for (const code of codes) {
    paths.push(
      template.replace("{resFolder}", res.folder).replace("{code}", code).replace("{res}", res.suffix)
    );
  }
  // If medres is requested and missing on server, gracefully fall back to lowres
  if (res.folder === "medres") {
    for (const code of codes) {
      paths.push(
        template.replace("{resFolder}", "lowres").replace("{code}", code).replace("{res}", "0.001")
      );
    }
  }
  return paths;
}

/** Fetch, decode, and cache the national Regions boundary file (startup step). */
async function loadRegions() {
  const cacheKey = "regions:lowres";
  if (state.renderedKeys.has(cacheKey)) return true;

  if (isOffline()) {
    showBanner("You are offline. Cannot download Philippine region boundaries yet.", "error", loadRegions);
    return false;
  }

  setLoading(true, "Loading Philippine regions…");
  try {
    const { data } = await fetchBoundaryTopoJson(CONFIG.DATA.REGION_CANDIDATES);
    const geojson = topoToGeoJson(data, ["country", "region", "adm1"]);
    state.geojsonCache.set(cacheKey, geojson);

    renderRegionsGeoJson(geojson);
    state.renderedKeys.add(cacheKey);
    populateRegionsSidebar();

    // Update header badge dynamically with real count from loaded dataset
    const count = state.regionsIndex.size;
    dom["region-count-label"].textContent = `${count} Regions`;
    dom["regions-meta"].textContent = `${count} loaded`;

    // Warn transparently if dataset appears to use the pre-NIR 17-region layout
    if (count === 17) {
      dom["vintage-warning"].textContent =
        "Loaded dataset uses 17 regions (pre-NIR 2024 layout)";
    } else if (count >= 18) {
      dom["vintage-warning"].textContent =
        `Loaded ${count} regions (check Sulu/EO 91 & recent edits)`;
    }

    return true;
  } catch (err) {
    console.error("Failed to load regions:", err);
    showBanner(
      `Could not load Philippine region boundaries (${err.message}). Check your internet connection or dataset availability.`,
      "error",
      () => {
        hideBanner();
        loadRegions().then(() => scheduleLazyLoad(true));
      }
    );
    dom["region-list"].innerHTML =
      '<p class="muted-text">Regions could not be loaded. Use the Retry button above.</p>';
    return false;
  } finally {
    setLoading(false);
  }
}

/** Load and cache a child file (province / municity / barangay) for one parent PSGC code. */
async function ensureChildBoundaryLoaded(level, parentPsgc, res, signal) {
  const normCode = getPsgcCandidates(parentPsgc)[0];
  if (!normCode) return null;

  const cacheKey = `${level}:${normCode}:${res.folder}`;
  if (state.geojsonCache.has(cacheKey)) {
    const cached = state.geojsonCache.get(cacheKey);
    if (!state.renderedKeys.has(cacheKey)) {
      renderChildGeoJson(level, cached, normCode, cacheKey);
      state.renderedKeys.add(cacheKey);
    }
    return cached;
  }

  if (state.inFlight.has(cacheKey)) {
    return state.inFlight.get(cacheKey);
  }

  const hintMap = {
    province: ["provdist", "province", "adm2"],
    municity: ["municit", "municip", "adm3"],
    barangay: ["bgysubmun", "barangay", "adm4"]
  };

  const promise = (async () => {
    const candidates = buildChildCandidates(level, normCode, res);
    const { data } = await fetchBoundaryTopoJson(candidates, signal);
    const geojson = topoToGeoJson(data, hintMap[level] || []);
    state.geojsonCache.set(cacheKey, geojson);
    renderChildGeoJson(level, geojson, normCode, cacheKey);
    state.renderedKeys.add(cacheKey);
    return geojson;
  })();

  state.inFlight.set(cacheKey, promise);
  try {
    return await promise;
  } finally {
    state.inFlight.delete(cacheKey);
  }
}

/** Debounce map pan/zoom events before triggering lazy loads. */
function scheduleLazyLoad(immediate = false) {
  clearTimeout(state.lazyTimer);
  if (immediate) {
    runLazyLoad();
  } else {
    state.lazyTimer = setTimeout(runLazyLoad, CONFIG.LAZY_LOAD.DEBOUNCE_MS);
  }
}

/**
 * Main lazy-loading coordinator:
 * Decides which administrative level matches the current zoom, shows only
 * relevant layer groups, and cascades fetches strictly for visible areas.
 */
async function runLazyLoad() {
  if (!state.map || state.regionsIndex.size === 0) return;

  const zoom = state.map.getZoom();
  const targetLevel = getLevelForZoom(zoom);
  const res = getResolutionForZoom(zoom);
  state.lastActiveLevel = targetLevel;
  updateActiveLevelLabel(targetLevel, zoom);
  updateVisibleLayerGroups(targetLevel);

  // At Region zoom (5-6), no child fetches are needed
  if (targetLevel === "region") return;

  if (isOffline()) {
    showBanner("Offline: showing only boundaries already cached in memory.", "warning");
    return;
  }

  // Cancel superseded in-flight pan requests
  if (state.lazyAbort) state.lazyAbort.abort();
  state.lazyAbort = new AbortController();
  const { signal } = state.lazyAbort;

  const viewBounds = state.map.getBounds().pad(CONFIG.LAZY_LOAD.BOUNDS_PAD_RATIO);
  const viewCenter = state.map.getCenter();

  try {
    // STEP 1: Provinces / Districts for visible regions
    const visibleRegions = [...state.regionsIndex.values()]
      .filter((r) => r.bounds && r.bounds.intersects(viewBounds))
      .sort((a, b) => distSq(a.bounds.getCenter(), viewCenter) - distSq(b.bounds.getCenter(), viewCenter))
      .slice(0, CONFIG.LAZY_LOAD.MAX_REGION_FILES_PER_PAN);

    const provRes = zoom >= CONFIG.ZOOM_LEVELS.MEDRES_MIN ? res : { folder: "lowres", suffix: "0.001" };
    const missingRegions = visibleRegions.filter(
      (r) => !state.renderedKeys.has(`province:${r.psgc}:${provRes.folder}`)
    );

    if (missingRegions.length > 0) {
      setLoading(true, `Loading provinces (${missingRegions.length})…`);
      try {
        await loadBatchWithSoftErrors("province", missingRegions.map((r) => r.psgc), provRes, signal);
      } finally {
        setLoading(false);
      }
    }

    if (targetLevel === "province" || signal.aborted) return;

    // STEP 2: Cities / Municipalities for visible provinces/districts
    const visibleProvinces = [...state.provincesIndex.values()]
      .filter((p) => p.bounds && p.bounds.intersects(viewBounds))
      .sort((a, b) => distSq(a.bounds.getCenter(), viewCenter) - distSq(b.bounds.getCenter(), viewCenter))
      .slice(0, CONFIG.LAZY_LOAD.MAX_PROVINCE_FILES_PER_PAN);

    const missingProvs = visibleProvinces.filter(
      (p) => !state.renderedKeys.has(`municity:${p.psgc}:${res.folder}`)
    );

    if (missingProvs.length > 0) {
      setLoading(true, `Loading cities & municipalities (${missingProvs.length})…`);
      try {
        await loadBatchWithSoftErrors("municity", missingProvs.map((p) => p.psgc), res, signal);
      } finally {
        setLoading(false);
      }
    }

    if (targetLevel === "municity" || signal.aborted) return;

    // STEP 3: Barangays / Sub-municipalities for visible cities/municipalities
    const visibleMunisAll = [...state.municitiesIndex.values()]
      .filter((m) => m.bounds && m.bounds.intersects(viewBounds))
      .sort((a, b) => distSq(a.bounds.getCenter(), viewCenter) - distSq(b.bounds.getCenter(), viewCenter));

    const cappedMunis = visibleMunisAll.slice(0, CONFIG.LAZY_LOAD.MAX_BARANGAY_FILES_PER_PAN);
    const missingMunis = cappedMunis.filter(
      (m) => !state.renderedKeys.has(`barangay:${m.psgc}:${res.folder}`)
    );

    if (visibleMunisAll.length > CONFIG.LAZY_LOAD.MAX_BARANGAY_FILES_PER_PAN) {
      showBanner(
        `Showing barangays for the ${CONFIG.LAZY_LOAD.MAX_BARANGAY_FILES_PER_PAN} nearest cities/towns to keep the map fast. Zoom in closer for more.`,
        "info"
      );
    }

    if (missingMunis.length > 0) {
      setLoading(true, `Loading barangays (${missingMunis.length})…`);
      try {
        await loadBatchWithSoftErrors("barangay", missingMunis.map((m) => m.psgc), res, signal);
      } finally {
        setLoading(false);
      }
    }
  } catch (err) {
    if (err.name === "AbortError") return;
    console.error("Lazy boundary load failed:", err);
    showBanner(`Some boundaries could not be loaded: ${err.message}`, "warning", () => {
      hideBanner();
      scheduleLazyLoad(true);
    });
  }
}

/** Fetch a batch of parent boundary files without letting one 404 kill the whole batch. */
async function loadBatchWithSoftErrors(level, parentCodes, res, signal) {
  let failures = 0;
  let lastMsg = "";
  const results = await Promise.allSettled(
    parentCodes.map((code) => ensureChildBoundaryLoaded(level, code, res, signal))
  );
  for (const r of results) {
    if (r.status === "rejected" && r.reason?.name !== "AbortError") {
      failures++;
      lastMsg = r.reason?.message || "Unknown error";
    }
  }
  if (failures > 0 && failures === parentCodes.length) {
    showBanner(
      `Could not load ${formatLevelLabel(level)} boundaries (${lastMsg}).`,
      "warning",
      () => {
        hideBanner();
        scheduleLazyLoad(true);
      }
    );
  }
}

/** Show the active administrative layer and subtle context borders above it. */
function updateVisibleLayerGroups(level) {
  const { regions, provinces, municities, barangays } = state.layers;
  if (!dom["toggle-boundaries"].checked) return;

  // Always keep higher levels faintly visible or hidden cleanly to prevent clutter
  if (level === "region") {
    showGroup(regions, true);
    showGroup(provinces, false);
    showGroup(municities, false);
    showGroup(barangays, false);
  } else if (level === "province") {
    showGroup(regions, false);
    showGroup(provinces, true);
    showGroup(municities, false);
    showGroup(barangays, false);
  } else if (level === "municity") {
    showGroup(regions, false);
    showGroup(provinces, false);
    showGroup(municities, true);
    showGroup(barangays, false);
  } else {
    showGroup(regions, false);
    showGroup(provinces, false);
    showGroup(municities, true); // Faint city outline behind barangays helps orientation
    showGroup(barangays, true);
  }
}

function showGroup(group, visible) {
  if (!group) return;
  const isShown = state.layers.boundariesRoot.hasLayer(group);
  if (visible && !isShown) state.layers.boundariesRoot.addLayer(group);
  if (!visible && isShown) state.layers.boundariesRoot.removeLayer(group);
}

function updateActiveLevelLabel(level, zoom) {
  const notes = {
    region: "zoom in (7+) for provinces",
    province: "zoom in (9+) for cities & municipalities",
    municity: "zoom in (12+) for barangays",
    barangay: "detailed barangay view"
  };
  dom["active-level-label"].innerHTML =
    `Active layer: <strong>${escapeHtml(formatLevelLabel(level))}</strong> (z${zoom} &mdash; ${escapeHtml(notes[level])})`;
}

/* ============================================================================
   7. RENDERING, HOVER/CLICK POPUPS, HIGHLIGHTING & BREADCRUMBS
   ============================================================================ */

/** Build consistent default Leaflet path styles for each administrative tier. */
function getDefaultStyle(level, index = 0) {
  if (level === "region") {
    const fills = CONFIG.STYLES.REGION_FILLS;
    return {
      color: CONFIG.STYLES.REGION_BORDER,
      weight: 1.6,
      opacity: 0.9,
      fillColor: fills[index % fills.length],
      fillOpacity: 0.28,
      pane: "boundariesPane"
    };
  }
  if (level === "province") {
    return {
      color: CONFIG.STYLES.PROVINCE_BORDER,
      weight: 1.3,
      opacity: 0.85,
      fillColor: "#dbe6b5",
      fillOpacity: 0.16,
      pane: "boundariesPane"
    };
  }
  if (level === "municity") {
    return {
      color: CONFIG.STYLES.MUNICITY_BORDER,
      weight: 1.1,
      opacity: 0.82,
      fillColor: "#f0dfa8",
      fillOpacity: 0.1,
      pane: "boundariesPane"
    };
  }
  return {
    color: CONFIG.STYLES.BARANGAY_BORDER,
    weight: 0.9,
    opacity: 0.78,
    dashArray: "3 2",
    fillColor: "#c9deab",
    fillOpacity: 0.12,
    pane: "boundariesPane"
  };
}

/** Render the national Regions GeoJSON and register each region's PSGC + bounds. */
function renderRegionsGeoJson(geojson) {
  let colorIndex = 0;
  const geoLayer = L.geoJSON(geojson, {
    pane: "boundariesPane",
    style: () => getDefaultStyle("region", colorIndex++),
    onEachFeature: (feature, layer) => {
      const props = feature.properties || {};
      const psgc = getPsgcCandidates(getProp(props, "adm1_psgc", "ADM1_PSGC", "psgc"))[0] || "";
      const name = getProp(props, "adm1_en", "ADM1_EN", "name", "NAME") || `Region ${psgc}`;
      const areaKm2 = getProp(props, "area_km2", "AREA_KM2");

      const meta = {
        level: "region",
        psgc,
        name,
        regionPsgc: psgc,
        regionName: name,
        areaKm2,
        parentChain: [name],
        layer
      };

      const bounds = layer.getBounds();
      state.regionsIndex.set(psgc, { psgc, name, bounds, layer, meta });
      attachFeatureInteractions(layer, meta);
    }
  });

  state.layers.regions.addLayer(geoLayer);
}

/** Render a child GeoJSON file (provinces, cities/municipalities, or barangays). */
function renderChildGeoJson(level, geojson, parentPsgc, cacheKey) {
  const targetGroup =
    level === "province"
      ? state.layers.provinces
      : level === "municity"
        ? state.layers.municities
        : state.layers.barangays;

  // Replace any older resolution layer for the same parent PSGC so shapes don't double-draw
  const prefix = `${level}:${parentPsgc}:`;
  targetGroup.eachLayer((existing) => {
    if (existing._cacheKey && existing._cacheKey.startsWith(prefix)) {
      targetGroup.removeLayer(existing);
      state.renderedKeys.delete(existing._cacheKey);
    }
  });

  let idx = 0;
  const geoLayer = L.geoJSON(geojson, {
    pane: "boundariesPane",
    style: () => getDefaultStyle(level, idx++),
    onEachFeature: (feature, layer) => {
      const props = feature.properties || {};
      const meta = extractFeatureMeta(level, props, parentPsgc, layer);
      const bounds = layer.getBounds();

      if (level === "province" && meta.psgc) {
        state.provincesIndex.set(meta.psgc, { ...meta, bounds, layer });
      } else if (level === "municity" && meta.psgc) {
        state.municitiesIndex.set(meta.psgc, { ...meta, bounds, layer });
      } else if (level === "barangay" && meta.psgc) {
        state.barangaysIndex.set(meta.psgc, { ...meta, bounds, layer });
      }

      attachFeatureInteractions(layer, meta);
    }
  });

  geoLayer._cacheKey = cacheKey;
  targetGroup.addLayer(geoLayer);
  updateVisibleLayerGroups(state.lastActiveLevel);
}

/** Build standardized metadata & full parent hierarchy from feature properties. */
function extractFeatureMeta(level, props, fallbackParentPsgc, layer) {
  const adm1Psgc = getPsgcCandidates(getProp(props, "adm1_psgc", "ADM1_PSGC"))[0] || "";
  const adm2Psgc = getPsgcCandidates(getProp(props, "adm2_psgc", "ADM2_PSGC"))[0] || "";
  const adm3Psgc = getPsgcCandidates(getProp(props, "adm3_psgc", "ADM3_PSGC"))[0] || "";
  const adm4Psgc = getPsgcCandidates(getProp(props, "adm4_psgc", "ADM4_PSGC"))[0] || "";

  let regionName = getProp(props, "adm1_en", "ADM1_EN");
  let provinceName = getProp(props, "adm2_en", "ADM2_EN");
  let municityName = getProp(props, "adm3_en", "ADM3_EN");
  let barangayName = getProp(props, "adm4_en", "ADM4_EN");

  // Fill in missing parent names from our already-loaded indexes
  if (!regionName && adm1Psgc && state.regionsIndex.has(adm1Psgc)) {
    regionName = state.regionsIndex.get(adm1Psgc).name;
  }
  if (!provinceName && adm2Psgc && state.provincesIndex.has(adm2Psgc)) {
    provinceName = state.provincesIndex.get(adm2Psgc).name;
  }
  if (!municityName && adm3Psgc && state.municitiesIndex.has(adm3Psgc)) {
    municityName = state.municitiesIndex.get(adm3Psgc).name;
  }

  // Fallback parent lookups if feature properties omit parent codes
  if (level === "province" && !regionName && state.regionsIndex.has(fallbackParentPsgc)) {
    regionName = state.regionsIndex.get(fallbackParentPsgc).name;
  }
  if (level === "municity" && state.provincesIndex.has(fallbackParentPsgc)) {
    const p = state.provincesIndex.get(fallbackParentPsgc);
    if (!provinceName) provinceName = p.name;
    if (!regionName) regionName = p.regionName;
  }
  if (level === "barangay" && state.municitiesIndex.has(fallbackParentPsgc)) {
    const m = state.municitiesIndex.get(fallbackParentPsgc);
    if (!municityName) municityName = m.name;
    if (!provinceName) provinceName = m.provinceName;
    if (!regionName) regionName = m.regionName;
  }

  const areaKm2 = getProp(props, "area_km2", "AREA_KM2");
  const geoLevel = getProp(props, "geo_level", "GEO_LEVEL");

  const psgc =
    level === "province" ? adm2Psgc
      : level === "municity" ? adm3Psgc
        : adm4Psgc;

  const name =
    (level === "province" ? provinceName
      : level === "municity" ? municityName
        : barangayName) ||
    getProp(props, "name", "NAME") ||
    `${formatLevelLabel(level)} ${psgc}`;

  const parentChain = [regionName, provinceName, municityName, barangayName].filter(Boolean);

  return {
    level,
    geoLevel,
    psgc,
    name,
    regionPsgc: adm1Psgc || (level === "province" ? fallbackParentPsgc : ""),
    regionName,
    provincePsgc: adm2Psgc || (level === "municity" ? fallbackParentPsgc : ""),
    provinceName,
    municityPsgc: adm3Psgc || (level === "barangay" ? fallbackParentPsgc : ""),
    municityName,
    areaKm2,
    parentChain,
    layer
  };
}

/** Attach hover highlight, tooltip, and click popup handlers to a polygon layer. */
function attachFeatureInteractions(layer, meta) {
  const defaultStyle = () => layer.options._baseStyle || getDefaultStyle(meta.level);
  layer.options._baseStyle = {
    color: layer.options.color,
    weight: layer.options.weight,
    opacity: layer.options.opacity,
    dashArray: layer.options.dashArray,
    fillColor: layer.options.fillColor,
    fillOpacity: layer.options.fillOpacity
  };

  layer.bindTooltip(
    `<strong>${escapeHtml(meta.name)}</strong><span class="tooltip-level">${escapeHtml(formatLevelLabel(meta.level))}</span>`,
    {
      sticky: true,
      direction: "top",
      offset: [0, -6],
      className: "atlas-tooltip"
    }
  );

  layer.on("mouseover", () => {
    if (layer === state.selectedLayer) return;
    layer.setStyle({
      weight: (defaultStyle().weight || 1.2) + 1.2,
      color: CONFIG.STYLES.HIGHLIGHT_STROKE,
      fillColor: CONFIG.STYLES.HOVER_FILL,
      fillOpacity: 0.36
    });
    if (layer.bringToFront) layer.bringToFront();
  });

  layer.on("mouseout", () => {
    if (layer === state.selectedLayer) return;
    layer.setStyle(defaultStyle());
  });

  layer.on("click", (e) => {
    L.DomEvent.stopPropagation(e);
    highlightLayer(layer, meta);
    const clickMeta = {
      ...meta,
      lat: e.latlng.lat,
      lng: e.latlng.lng
    };
    showFeaturePopup(clickMeta, e.latlng);
    updateSidebarInfo(clickMeta);
    updateBreadcrumb(clickMeta);
  });
}

/** Visually highlight a selected polygon and reset the previously selected one. */
function highlightLayer(layer, meta) {
  if (state.selectedLayer && state.selectedLayer !== layer && state.selectedLayer.options?._baseStyle) {
    state.selectedLayer.setStyle(state.selectedLayer.options._baseStyle);
  }
  state.selectedLayer = layer;
  state.selectedMeta = meta;
  if (layer && layer.setStyle) {
    layer.setStyle({
      color: CONFIG.STYLES.HIGHLIGHT_STROKE,
      weight: 2.8,
      opacity: 1,
      dashArray: null,
      fillColor: CONFIG.STYLES.HIGHLIGHT_FILL,
      fillOpacity: 0.38
    });
    if (layer.bringToFront) layer.bringToFront();
  }
  markActiveRegionItem(meta?.regionPsgc);
}

/** Open a standardized popup with name, level, parent chain, PSGC, and coordinates. */
function showFeaturePopup(meta, latlng) {
  const parentsHtml =
    meta.parentChain && meta.parentChain.length > 0
      ? escapeHtml(meta.parentChain.join(" › "))
      : "Philippines";

  const rows = [
    `<dt>Hierarchy:</dt><dd>${parentsHtml}</dd>`
  ];
  if (meta.psgc) rows.push(`<dt>PSGC:</dt><dd>${escapeHtml(meta.psgc)}</dd>`);
  if (meta.areaKm2) {
    const areaNum = Number(meta.areaKm2);
    const areaStr = Number.isFinite(areaNum) ? `${areaNum.toFixed(2)} km²` : escapeHtml(meta.areaKm2);
    rows.push(`<dt>Area:</dt><dd>${areaStr}</dd>`);
  }
  if (Number.isFinite(meta.lat) && Number.isFinite(meta.lng)) {
    rows.push(`<dt>Coords:</dt><dd>${escapeHtml(formatCoords(meta.lat, meta.lng))}</dd>`);
  }
  if (meta.source) {
    rows.push(`<dt>Source:</dt><dd>${escapeHtml(meta.source)}</dd>`);
  }

  const noteHtml = meta.note ? `<div class="popup-note">${escapeHtml(meta.note)}</div>` : "";
  const levelDisplay = meta.geoLevel ? `${formatLevelLabel(meta.level)} (${meta.geoLevel})` : formatLevelLabel(meta.level);

  const html = `
    <div class="popup-title">${escapeHtml(meta.name)}</div>
    <div class="popup-level">${escapeHtml(levelDisplay)}</div>
    <dl class="popup-grid">${rows.join("")}</dl>
    ${noteHtml}
  `;

  L.popup({ maxWidth: 300 })
    .setLatLng(latlng)
    .setContent(html)
    .openOn(state.map);
}

/** Update the sidebar Selected Area card. */
function updateSidebarInfo(meta) {
  const rows = [];
  if (meta.parentChain && meta.parentChain.length > 0) {
    rows.push(`<dt>Parents</dt><dd>${escapeHtml(meta.parentChain.join(" › "))}</dd>`);
  }
  if (meta.psgc) rows.push(`<dt>PSGC</dt><dd>${escapeHtml(meta.psgc)}</dd>`);
  if (meta.areaKm2) {
    const areaNum = Number(meta.areaKm2);
    const areaStr = Number.isFinite(areaNum) ? `${areaNum.toFixed(2)} km²` : escapeHtml(meta.areaKm2);
    rows.push(`<dt>Area</dt><dd>${areaStr}</dd>`);
  }
  if (Number.isFinite(meta.lat) && Number.isFinite(meta.lng)) {
    rows.push(`<dt>Coords</dt><dd>${escapeHtml(formatCoords(meta.lat, meta.lng))}</dd>`);
  }
  if (meta.source) rows.push(`<dt>Source</dt><dd>${escapeHtml(meta.source)}</dd>`);

  const noteHtml = meta.note ? `<p class="popup-note">${escapeHtml(meta.note)}</p>` : "";

  const canZoomIn = meta.layer && meta.layer.getBounds && meta.level !== "barangay";
  const nextZoom =
    meta.level === "region" ? CONFIG.ZOOM_LEVELS.PROVINCE_MIN
      : meta.level === "province" ? CONFIG.ZOOM_LEVELS.MUNICITY_MIN
        : CONFIG.ZOOM_LEVELS.BARANGAY_MIN;

  dom["selected-info"].innerHTML = `
    <div class="info-card-title">${escapeHtml(meta.name)}</div>
    <div class="info-card-level">${escapeHtml(formatLevelLabel(meta.level))}</div>
    <dl class="info-dl">${rows.join("")}</dl>
    ${noteHtml}
    ${canZoomIn ? `<div class="info-actions"><button type="button" class="info-action-btn" id="btn-drill-down">Zoom to ${escapeHtml(meta.level === "region" ? "provinces" : meta.level === "province" ? "cities/towns" : "barangays")}</button></div>` : ""}
  `;

  const drillBtn = document.getElementById("btn-drill-down");
  if (drillBtn && meta.layer?.getBounds) {
    drillBtn.addEventListener("click", () => {
      state.map.fitBounds(meta.layer.getBounds(), { padding: [24, 24], maxZoom: nextZoom });
      closeMobileSidebar();
    });
  }
}

/** Update the clickable Region > Province > City > Barangay breadcrumb. */
function updateBreadcrumb(meta) {
  const crumbs = [{ label: "Philippines", action: () => resetMapView() }];

  if (meta?.regionName) {
    crumbs.push({
      label: meta.regionName,
      action: () => {
        const reg = state.regionsIndex.get(meta.regionPsgc);
        if (reg) {
          state.map.fitBounds(reg.bounds, { padding: [24, 24], maxZoom: CONFIG.ZOOM_LEVELS.PROVINCE_MIN });
          highlightLayer(reg.layer, reg.meta);
          updateSidebarInfo(reg.meta);
        }
      }
    });
  }
  if (meta?.provinceName) {
    crumbs.push({
      label: meta.provinceName,
      action: () => {
        const prov = state.provincesIndex.get(meta.provincePsgc);
        if (prov) {
          state.map.fitBounds(prov.bounds, { padding: [24, 24], maxZoom: CONFIG.ZOOM_LEVELS.MUNICITY_MIN });
          highlightLayer(prov.layer, prov.meta || prov);
        }
      }
    });
  }
  if (meta?.municityName) {
    crumbs.push({
      label: meta.municityName,
      action: () => {
        const muni = state.municitiesIndex.get(meta.municityPsgc);
        if (muni) {
          state.map.fitBounds(muni.bounds, { padding: [24, 24], maxZoom: CONFIG.ZOOM_LEVELS.BARANGAY_MIN });
          highlightLayer(muni.layer, muni.meta || muni);
        }
      }
    });
  }
  if (meta?.level === "barangay" || meta?.level === "purok") {
    crumbs.push({ label: meta.name, action: null });
  } else if (meta && !meta.regionName && meta.name) {
    crumbs.push({ label: meta.name, action: null });
  }

  dom["breadcrumb"].innerHTML = "";
  crumbs.forEach((crumb, i) => {
    if (i > 0) {
      const sep = document.createElement("span");
      sep.className = "crumb-sep";
      sep.setAttribute("aria-hidden", "true");
      sep.textContent = "›";
      dom["breadcrumb"].appendChild(sep);
    }
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `crumb-btn ${i === crumbs.length - 1 ? "active" : ""}`;
    btn.textContent = crumb.label;
    if (crumb.action && i < crumbs.length - 1) {
      btn.addEventListener("click", crumb.action);
    } else {
      btn.setAttribute("aria-current", "page");
    }
    dom["breadcrumb"].appendChild(btn);
  });
}

/** Populate sidebar list of regions directly from the loaded GeoJSON data. */
function populateRegionsSidebar() {
  const sorted = [...state.regionsIndex.values()].sort((a, b) =>
    a.name.localeCompare(b.name)
  );
  dom["region-list"].innerHTML = "";

  for (const reg of sorted) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "region-item";
    btn.setAttribute("role", "listitem");
    btn.dataset.psgc = reg.psgc;
    btn.innerHTML = `<span>${escapeHtml(reg.name)}</span><span class="region-item-code">${escapeHtml(reg.psgc)}</span>`;
    btn.addEventListener("click", () => {
      state.map.fitBounds(reg.bounds, { padding: [24, 24], maxZoom: CONFIG.ZOOM_LEVELS.PROVINCE_MIN });
      highlightLayer(reg.layer, reg.meta);
      const center = reg.bounds.getCenter();
      const meta = { ...reg.meta, lat: center.lat, lng: center.lng };
      updateSidebarInfo(meta);
      updateBreadcrumb(meta);
      showFeaturePopup(meta, center);
      closeMobileSidebar();
    });
    dom["region-list"].appendChild(btn);
  }
}

function markActiveRegionItem(regionPsgc) {
  dom["region-list"].querySelectorAll(".region-item").forEach((el) => {
    el.classList.toggle("active", Boolean(regionPsgc) && el.dataset.psgc === regionPsgc);
  });
}

/* ============================================================================
   8. SEARCH & AUTOCOMPLETE
      - Keystroke autocomplete: instant local index (puroks.json + loaded PSGC +
        reference cities) + debounced (>=600ms) Photon OSM autocomplete.
      - Explicit Enter / Go submit: Nominatim (countrycodes=ph, max 1 req/sec,
        never called on keystrokes to strictly follow OSM policy).
      - Purok queries with no match show:
        "Purok data is not available for this area" and still find parent barangay.
   ============================================================================ */

/** Gracefully load optional local ./puroks.json without failing when absent. */
async function loadLocalPuroks() {
  try {
    const res = await fetch(CONFIG.DATA.PUROKS_FILE);
    if (!res.ok) return; // File not created yet — expected and silent
    const data = await res.json();
    if (!Array.isArray(data)) {
      console.warn("puroks.json must be a JSON array.");
      return;
    }

    state.localPuroks = data
      .filter((item) => item && item.name && Number.isFinite(Number(item.lat)) && Number.isFinite(Number(item.lng)))
      .map((item) => ({
        name: String(item.name).trim(),
        barangay: String(item.barangay || "").trim(),
        city: String(item.city || "").trim(),
        province: String(item.province || "").trim(),
        lat: Number(item.lat),
        lng: Number(item.lng),
        level: "purok",
        source: "Local puroks.json"
      }));

    renderLocalPurokMarkers();
  } catch {
    // Missing file (404 / file:// CORS) — keep silently empty
  }
}

/** Draw markers for user-provided points in puroks.json. */
function renderLocalPurokMarkers() {
  state.layers.puroks.clearLayers();
  for (const p of state.localPuroks) {
    const marker = L.marker([p.lat, p.lng], {
      pane: "markersPane",
      title: `${p.name} (${p.barangay || p.city})`,
      icon: L.divIcon({
        className: "",
        html: '<div class="purok-pin"></div>',
        iconSize: [14, 14],
        iconAnchor: [7, 14]
      })
    });

    marker.on("click", () => {
      const meta = {
        name: p.name,
        level: "purok",
        parentChain: [p.province, p.city, p.barangay, p.name].filter(Boolean),
        lat: p.lat,
        lng: p.lng,
        source: p.source
      };
      showFeaturePopup(meta, L.latLng(p.lat, p.lng));
      updateSidebarInfo(meta);
      updateBreadcrumb(meta);
    });

    marker.addTo(state.layers.puroks);
  }
}

/** Search local sources immediately (works offline and handles duplicate names). */
function searchLocalSources(query) {
  const qNorm = normalizePlaceName(query);
  const qLower = query.toLowerCase().trim();
  const tokens = qLower.split(",").map((s) => normalizePlaceName(s)).filter(Boolean);
  const results = [];

  const matchesTokens = (textNorm) =>
    tokens.length === 0 ? textNorm.includes(qNorm) : tokens.every((t) => textNorm.includes(t));

  // 1. Custom local puroks.json
  for (const p of state.localPuroks) {
    const hay = normalizePlaceName(`${p.name} ${p.barangay} ${p.city} ${p.province}`);
    if (hay.includes(qNorm) || matchesTokens(hay)) {
      results.push({
        name: p.name,
        level: "purok",
        parentText: [p.barangay, p.city, p.province].filter(Boolean).join(", "),
        lat: p.lat,
        lng: p.lng,
        source: "Local puroks.json",
        barangayHint: p.barangay
      });
    }
  }

  // 2. Loaded PSGC regions, provinces, cities, barangays
  const checkIndex = (indexMap, level) => {
    for (const item of indexMap.values()) {
      const meta = item.meta || item;
      const parentChain = meta.parentChain || [];
      const hay = normalizePlaceName(`${item.name} ${parentChain.join(", ")}`);
      if (hay.includes(qNorm) || matchesTokens(hay)) {
        const center = item.bounds?.getCenter();
        if (!center) continue;
        results.push({
          name: item.name,
          level,
          psgc: item.psgc,
          parentText: parentChain.slice(0, -1).join(", ") || "Philippines",
          lat: center.lat,
          lng: center.lng,
          bounds: item.bounds,
          layer: item.layer,
          regionPsgc: meta.regionPsgc,
          regionName: meta.regionName,
          provincePsgc: meta.provincePsgc,
          provinceName: meta.provinceName,
          municityPsgc: meta.municityPsgc,
          municityName: meta.municityName,
          areaKm2: meta.areaKm2,
          source: "Loaded boundary data"
        });
      }
    }
  };
  checkIndex(state.regionsIndex, "region");
  checkIndex(state.provincesIndex, "province");
  checkIndex(state.municitiesIndex, "municity");
  checkIndex(state.barangaysIndex, "barangay");

  // 3. Major reference cities
  for (const city of REFERENCE_CITIES) {
    const hay = normalizePlaceName(`${city.name} ${city.province} ${city.region}`);
    if (hay.includes(qNorm) || matchesTokens(hay)) {
      results.push({
        name: city.name,
        level: "municity",
        parentText: `${city.province}, ${city.region}`,
        lat: city.lat,
        lng: city.lng,
        source: "Atlas reference city"
      });
    }
  }

  return results.slice(0, 6);
}

/** Query Photon (OSM-based autocomplete endpoint) with PH filtering and >=1 req/s throttle. */
async function queryPhoton(query, signal) {
  const elapsed = Date.now() - state.lastPhotonTime;
  if (elapsed < CONFIG.SEARCH.MIN_INTERVAL_MS) {
    await delay(CONFIG.SEARCH.MIN_INTERVAL_MS - elapsed);
  }
  if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
  state.lastPhotonTime = Date.now();

  const url = new URL(CONFIG.SEARCH.PHOTON_URL);
  url.searchParams.set("q", query);
  url.searchParams.set("limit", String(CONFIG.SEARCH.MAX_SUGGESTIONS));
  url.searchParams.set("bbox", CONFIG.SEARCH.PH_BBOX);
  url.searchParams.set("lat", String(CONFIG.MAP.DEFAULT_CENTER[0]));
  url.searchParams.set("lon", String(CONFIG.MAP.DEFAULT_CENTER[1]));

  const data = await fetchJsonWithTimeout(url.toString(), signal);
  const features = Array.isArray(data.features) ? data.features : [];

  return features
    .filter((f) => {
      const cc = String(f.properties?.countrycode || "").toUpperCase();
      return cc === "PH";
    })
    .map((f) => {
      const p = f.properties || {};
      const [lng, lat] = f.geometry?.coordinates || [NaN, NaN];
      const level = classifyOsmPlace(p.name, p.osm_key, p.osm_value, p.type);
      const parents = [p.district, p.locality, p.city, p.county, p.state]
        .filter(Boolean)
        .filter((v, i, arr) => v !== p.name && arr.indexOf(v) === i);

      return {
        name: p.name || p.city || p.state || "Unnamed place",
        level,
        parentText: parents.join(", ") || "Philippines",
        lat,
        lng,
        bbox: p.extent ? [[p.extent[3], p.extent[0]], [p.extent[1], p.extent[2]]] : null,
        source: "OpenStreetMap (Photon)"
      };
    })
    .filter((r) => Number.isFinite(r.lat) && Number.isFinite(r.lng));
}

/** Query Nominatim strictly on explicit submit (countrycodes=ph, >=1 req/s). */
async function queryNominatim(query) {
  const elapsed = Date.now() - state.lastNominatimTime;
  if (elapsed < CONFIG.SEARCH.MIN_INTERVAL_MS) {
    await delay(CONFIG.SEARCH.MIN_INTERVAL_MS - elapsed);
  }
  state.lastNominatimTime = Date.now();

  const url = new URL(CONFIG.SEARCH.NOMINATIM_URL);
  url.searchParams.set("q", query);
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("countrycodes", CONFIG.SEARCH.COUNTRY_CODE);
  url.searchParams.set("addressdetails", "1");
  url.searchParams.set("limit", String(CONFIG.SEARCH.MAX_SUGGESTIONS));

  const data = await fetchJsonWithTimeout(url.toString());
  if (!Array.isArray(data)) return [];

  return data
    .map((item) => {
      const addr = item.address || {};
      const displayName = String(item.display_name || "");
      const name =
        item.name ||
        addr.neighbourhood ||
        addr.hamlet ||
        addr.suburb ||
        addr.village ||
        addr.quarter ||
        addr.city ||
        addr.town ||
        addr.municipality ||
        addr.state ||
        displayName.split(",")[0] ||
        "Unnamed place";

      const level = classifyOsmPlace(name, item.category, item.type, item.addresstype);
      const parents = [
        addr.village || addr.suburb || addr.quarter,
        addr.city || addr.town || addr.municipality,
        addr.province || addr.state || addr.county,
        addr.region
      ]
        .filter(Boolean)
        .filter((v, i, arr) => v !== name && arr.indexOf(v) === i);

      const bb = item.boundingbox
        ? [
            [Number(item.boundingbox[0]), Number(item.boundingbox[2])],
            [Number(item.boundingbox[1]), Number(item.boundingbox[3])]
          ]
        : null;

      return {
        name,
        level,
        parentText: parents.join(", ") || displayName.replace(/^[^,]+,\s*/, "") || "Philippines",
        lat: Number(item.lat),
        lng: Number(item.lon),
        bbox: bb,
        source: "OpenStreetMap (Nominatim)"
      };
    })
    .filter((r) => Number.isFinite(r.lat) && Number.isFinite(r.lng));
}

/** Classify OSM place tags into Philippine levels (region/province/municity/barangay/purok). */
function classifyOsmPlace(name, osmKey, osmValue, extraType) {
  const n = String(name || "").trim().toLowerCase();
  const val = String(osmValue || extraType || "").toLowerCase();

  if (/\b(purok|sitio)\b/i.test(n) || n.startsWith("prk.")) {
    return "purok";
  }
  if (["neighbourhood", "hamlet", "isolated_dwelling"].includes(val)) {
    return "purok";
  }
  if (["suburb", "quarter", "village", "barangay"].includes(val)) {
    return "barangay";
  }
  if (["city", "town", "municipality"].includes(val)) return "municity";
  if (["province", "county"].includes(val)) return "province";
  if (["region", "state"].includes(val)) return "region";
  return "barangay";
}

/** Detect if a query explicitly asks for a purok and extract the parent area text. */
function parsePurokQuery(query) {
  const match = query.match(/^\s*purok\s+[^,]+,\s*(.+)$/i);
  if (match) {
    return { isPurok: true, parentArea: match[1].trim() };
  }
  return { isPurok: /\bpurok\b/i.test(query), parentArea: "" };
}

/** Deduplicate merged suggestion entries by normalized name + rounded coords. */
function deduplicateSuggestions(items) {
  const seen = new Set();
  const out = [];
  for (const item of items) {
    const key = `${normalizePlaceName(item.name)}|${item.lat.toFixed(3)}|${item.lng.toFixed(3)}`;
    if (!seen.has(key)) {
      seen.add(key);
      out.push(item);
    }
  }
  return out.slice(0, CONFIG.SEARCH.MAX_SUGGESTIONS);
}

/** Render autocomplete suggestion dropdown with keyboard aria states. */
function renderSuggestions(items, { warningText = "", emptyText = "" } = {}) {
  state.suggestions = items;
  state.activeSuggestionIndex = -1;
  const list = dom["search-suggestions"];
  list.innerHTML = "";

  if (warningText) {
    const warn = document.createElement("li");
    warn.className = "suggestion-warning";
    warn.setAttribute("role", "presentation");
    warn.textContent = warningText;
    list.appendChild(warn);
  }

  if (items.length === 0) {
    const li = document.createElement("li");
    li.className = "suggestion-empty";
    li.setAttribute("role", "option");
    li.setAttribute("aria-disabled", "true");
    li.textContent = emptyText || "No results found in the Philippines. Try \"Poblacion, Santo Tomas, La Union\".";
    list.appendChild(li);
  } else {
    items.forEach((item, idx) => {
      const li = document.createElement("li");
      li.className = "suggestion-item";
      li.id = `suggestion-${idx}`;
      li.setAttribute("role", "option");
      li.setAttribute("aria-selected", "false");

      const badgeClass =
        item.level === "purok" ? "is-purok"
          : item.level === "barangay" ? "is-barangay" : "";

      li.innerHTML = `
        <div class="suggestion-top">
          <span class="suggestion-name">${escapeHtml(item.name)}</span>
          <span class="suggestion-badge ${badgeClass}">${escapeHtml(formatLevelLabel(item.level))}</span>
        </div>
        <div class="suggestion-parent">${escapeHtml(item.parentText || "Philippines")}</div>
        <div class="suggestion-source">${escapeHtml(item.source || "")}</div>
      `;

      li.addEventListener("mousedown", (e) => {
        // Use mousedown so selection runs before input blur closes the menu
        e.preventDefault();
        selectSearchResult(item);
      });

      list.appendChild(li);
    });
  }

  list.hidden = false;
  dom["search-input"].setAttribute("aria-expanded", "true");
}

function closeSuggestions() {
  dom["search-suggestions"].hidden = true;
  dom["search-input"].setAttribute("aria-expanded", "false");
  dom["search-input"].removeAttribute("aria-activedescendant");
  state.activeSuggestionIndex = -1;
}

/** Handle live typing in the search box (local instantly + debounced Photon). */
function handleSearchInput() {
  const query = dom["search-input"].value.trim();
  dom["search-clear"].hidden = query.length === 0;

  clearTimeout(state.searchDebounceTimer);
  if (state.searchAbort) state.searchAbort.abort();

  if (query.length < CONFIG.SEARCH.MIN_QUERY_LENGTH) {
    closeSuggestions();
    return;
  }

  // Instant local suggestions (works offline too)
  const localHits = searchLocalSources(query);
  if (localHits.length > 0) {
    renderSuggestions(localHits);
  }

  if (isOffline()) {
    renderSuggestions(localHits, {
      warningText: "Offline mode: showing cached & local matches only.",
      emptyText: "No offline matches found. Reconnect to search all Philippine locations."
    });
    return;
  }

  state.searchDebounceTimer = setTimeout(async () => {
    state.searchAbort = new AbortController();
    const { signal } = state.searchAbort;

    try {
      const remoteHits = await queryPhoton(query, signal);
      const merged = deduplicateSuggestions([...localHits, ...remoteHits]);
      const purokInfo = parsePurokQuery(query);

      // If user typed a purok query and no purok matched, clearly notify & fall back to parent area
      if (purokInfo.isPurok && !merged.some((r) => r.level === "purok")) {
        let fallbackHits = merged;
        if (purokInfo.parentArea && fallbackHits.length === 0) {
          fallbackHits = await queryPhoton(purokInfo.parentArea, signal);
        }
        renderSuggestions(fallbackHits, {
          warningText: "Purok data is not available for this area. Showing parent barangay/area matches instead."
        });
        return;
      }

      renderSuggestions(merged);
    } catch (err) {
      if (err.name === "AbortError") return;
      console.warn("Photon autocomplete error:", err);
      renderSuggestions(localHits, {
        warningText: "Live autocomplete is temporarily unavailable. Press Enter to search via Nominatim."
      });
    }
  }, CONFIG.SEARCH.DEBOUNCE_MS);
}

/** Handle explicit form submit (Enter or Go button) via Nominatim. */
async function handleSearchSubmit(e) {
  e.preventDefault();
  const query = dom["search-input"].value.trim();
  if (!query) return;

  // If user navigated suggestions with Arrow keys, pick that active item
  if (
    !dom["search-suggestions"].hidden &&
    state.activeSuggestionIndex >= 0 &&
    state.suggestions[state.activeSuggestionIndex]
  ) {
    selectSearchResult(state.suggestions[state.activeSuggestionIndex]);
    return;
  }

  clearTimeout(state.searchDebounceTimer);
  if (state.searchAbort) state.searchAbort.abort();

  const localHits = searchLocalSources(query);
  if (isOffline()) {
    renderSuggestions(localHits, {
      warningText: "You are offline. Showing local matches only.",
      emptyText: "No cached matches found while offline."
    });
    return;
  }

  setLoading(true, "Searching OpenStreetMap (Nominatim)…");
  try {
    const purokInfo = parsePurokQuery(query);
    let results = await queryNominatim(query);
    let warningText = "";

    // Warn gracefully if a user enters a query with "suburb" place data or purok
    if (purokInfo.isPurok && !results.some((r) => r.level === "purok") && !localHits.some((r) => r.level === "purok")) {
      warningText = "Purok data is not available for this area.";
      if (purokInfo.parentArea) {
        const parentResults = await queryNominatim(purokInfo.parentArea);
        if (parentResults.length > 0) {
          results = parentResults;
          warningText = "Purok data is not available for this area. Showing its parent barangay/location instead.";
        }
      }
    }

    const merged = deduplicateSuggestions([...localHits, ...results]);
    if (merged.length === 1 && !warningText) {
      selectSearchResult(merged[0]);
    } else {
      renderSuggestions(merged, {
        warningText,
        emptyText: `No results found for "${query}". Check the spelling or try "Barangay, City, Province".`
      });
    }
  } catch (err) {
    console.error("Nominatim search error:", err);
    const hint = err.status === 429
      ? "Search rate limit reached. Please wait a couple of seconds and try again."
      : "Search service failed. Check your connection (and serve over http://localhost rather than file://).";
    showBanner(hint, "error", () => handleSearchSubmit(e));
    renderSuggestions(localHits, { warningText: hint });
  } finally {
    setLoading(false);
  }
}

/** Fly to a chosen search result, lazily load & highlight its boundary (or drop a marker). */
async function selectSearchResult(item) {
  closeSuggestions();
  dom["search-input"].value = item.name;
  dom["search-clear"].hidden = false;
  state.layers.searchMarker.clearLayers();

  const targetZoom =
    item.level === "region" ? CONFIG.ZOOM_LEVELS.PROVINCE_MIN - 1
      : item.level === "province" ? CONFIG.ZOOM_LEVELS.PROVINCE_MIN + 1
        : item.level === "municity" ? CONFIG.ZOOM_LEVELS.MUNICITY_MIN + 1
          : item.level === "barangay" ? CONFIG.ZOOM_LEVELS.BARANGAY_MIN + 1
            : 15; // purok

  // Direct jump if we already have the exact polygon layer
  if (item.layer && item.bounds) {
    state.map.fitBounds(item.bounds, { padding: [28, 28], maxZoom: targetZoom });
    highlightLayer(item.layer, item);
    const center = item.bounds.getCenter();
    const meta = {
      ...item,
      parentChain: item.parentText ? [...item.parentText.split(", "), item.name] : [item.name],
      lat: center.lat,
      lng: center.lng
    };
    showFeaturePopup(meta, center);
    updateSidebarInfo(meta);
    updateBreadcrumb(meta);
    return;
  }

  // Fly to result coordinates / bounding box (skip wait if already centered there)
  const targetLatLng = L.latLng(item.lat, item.lng);
  const alreadyThere =
    state.map.getZoom() === targetZoom &&
    state.map.getCenter().distanceTo(targetLatLng) < 250;

  if (!alreadyThere) {
    if (item.bbox && item.level !== "purok") {
      state.map.flyToBounds(item.bbox, { padding: [30, 30], maxZoom: targetZoom, duration: 0.7 });
    } else {
      state.map.flyTo(targetLatLng, targetZoom, { duration: 0.7 });
    }
    await waitForMoveEnd(950);
  }

  // Ensure boundaries around the destination are loaded so we can highlight a real polygon
  await runLazyLoad();

  // For puroks: drop a distinct marker (never fabricate a boundary polygon!)
  if (item.level === "purok") {
    dropResultMarker(item, targetLatLng, "Purok point marker shown (no official purok boundary polygons exist).");
    return;
  }

  // Try to find the matching real polygon by normalized name + containing point
  const matched = findMatchingLoadedPolygon(item.level, item.name, targetLatLng);
  if (matched) {
    highlightLayer(matched.layer, matched);
    const meta = {
      ...matched,
      lat: item.lat,
      lng: item.lng,
      source: `${matched.source || "PSA/PSGC boundary"} (located via ${item.source})`
    };
    showFeaturePopup(meta, targetLatLng);
    updateSidebarInfo(meta);
    updateBreadcrumb(meta);
  } else {
    dropResultMarker(
      item,
      targetLatLng,
      "Exact boundary polygon was not matched in the loaded dataset. Showing geocoded point."
    );
  }
}

function waitForMoveEnd(timeoutMs = 900) {
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      state.map.off("moveend", finish);
      resolve();
    };
    state.map.once("moveend", finish);
    setTimeout(finish, timeoutMs);
  });
}

/** Drop a marker when a result has no polygon boundary (e.g., puroks or unmatched names). */
function dropResultMarker(item, latlng, note) {
  const isPurok = item.level === "purok";
  const marker = L.marker(latlng, {
    pane: "markersPane",
    icon: L.divIcon({
      className: "",
      html: `<div class="${isPurok ? "purok-pin" : "search-pin"}"></div>`,
      iconSize: [18, 18],
      iconAnchor: [9, 18]
    })
  }).addTo(state.layers.searchMarker);

  const meta = {
    name: item.name,
    level: item.level,
    parentChain: item.parentText ? [...item.parentText.split(", "), item.name] : [item.name],
    lat: latlng.lat,
    lng: latlng.lng,
    source: item.source,
    note
  };

  marker.on("click", () => showFeaturePopup(meta, latlng));
  showFeaturePopup(meta, latlng);
  updateSidebarInfo(meta);
  updateBreadcrumb(meta);
}

/** Match a geocoded result against loaded real polygons using name and proximity. */
function findMatchingLoadedPolygon(level, targetName, latlng) {
  const indexMap =
    level === "region" ? state.regionsIndex
      : level === "province" ? state.provincesIndex
        : level === "municity" ? state.municitiesIndex
          : state.barangaysIndex;

  const targetNorm = normalizePlaceName(targetName);
  let best = null;
  let bestScore = Infinity;

  for (const entry of indexMap.values()) {
    const entryNorm = normalizePlaceName(entry.name);
    if (!entryNorm) continue;

    const nameMatches =
      entryNorm === targetNorm ||
      entryNorm.includes(targetNorm) ||
      targetNorm.includes(entryNorm);

    if (!nameMatches || !entry.bounds) continue;

    const containsPoint = entry.bounds.contains(latlng);
    const dist = distSq(entry.bounds.getCenter(), latlng);
    // Prioritize exact polygon containing the coordinate, then exact name match
    const score = (containsPoint ? 0 : 10) + (entryNorm === targetNorm ? 0 : 2) + dist;

    if (score < bestScore) {
      bestScore = score;
      best = entry.meta || entry;
    }
  }

  return best;
}

/* ============================================================================
   9. UI CONTROLS & EVENT WIRING
   ============================================================================ */
function resetMapView() {
  state.map.closePopup();
  state.layers.searchMarker.clearLayers();
  if (state.selectedLayer && state.selectedLayer.options?._baseStyle) {
    state.selectedLayer.setStyle(state.selectedLayer.options._baseStyle);
  }
  state.selectedLayer = null;
  state.selectedMeta = null;
  markActiveRegionItem(null);
  updateBreadcrumb(null);
  state.map.fitBounds(CONFIG.MAP.FIT_BOUNDS, { padding: [16, 16] });
}

function switchBaseMap(key) {
  if (!state.baseLayers[key] || state.currentBaseMap === key) return;
  state.map.removeLayer(state.baseLayers[state.currentBaseMap]);
  state.baseLayers[key].addTo(state.map);
  state.currentBaseMap = key;

  const tilePane = state.map.getPane("tilePane");
  if (tilePane) {
    tilePane.classList.toggle("atlas-tint-osm", key === "osm");
  }

  document.querySelectorAll(".basemap-btn").forEach((btn) => {
    const isActive = btn.dataset.basemap === key;
    btn.classList.toggle("active", isActive);
    btn.setAttribute("aria-checked", String(isActive));
  });
}

function toggleOverlayLayer(group, visible) {
  if (!group) return;
  if (visible) {
    if (!state.map.hasLayer(group)) group.addTo(state.map);
  } else if (state.map.hasLayer(group)) {
    state.map.removeLayer(group);
  }
}

function openMobileSidebar() {
  dom["atlas-sidebar"].classList.add("is-open");
  dom["sidebar-backdrop"].hidden = false;
  dom["sidebar-toggle"].setAttribute("aria-expanded", "true");
}

function closeMobileSidebar() {
  dom["atlas-sidebar"].classList.remove("is-open");
  dom["sidebar-backdrop"].hidden = true;
  dom["sidebar-toggle"].setAttribute("aria-expanded", "false");
}

function wireUiEvents() {
  // Zoom & Reset buttons
  dom["btn-zoom-in"].addEventListener("click", () => state.map.zoomIn());
  dom["btn-zoom-out"].addEventListener("click", () => state.map.zoomOut());
  dom["btn-reset-view"].addEventListener("click", resetMapView);

  // Base map switcher buttons
  document.querySelectorAll(".basemap-btn").forEach((btn) => {
    btn.addEventListener("click", () => switchBaseMap(btn.dataset.basemap));
  });

  // Overlay checkboxes
  dom["toggle-boundaries"].addEventListener("change", (e) => {
    toggleOverlayLayer(state.layers.boundariesRoot, e.target.checked);
    if (e.target.checked) updateVisibleLayerGroups(state.lastActiveLevel);
  });
  dom["toggle-graticule"].addEventListener("change", (e) =>
    toggleOverlayLayer(state.layers.graticule, e.target.checked)
  );
  dom["toggle-labels"].addEventListener("change", (e) =>
    toggleOverlayLayer(state.layers.labels, e.target.checked)
  );
  dom["toggle-cities"].addEventListener("change", (e) =>
    toggleOverlayLayer(state.layers.cities, e.target.checked)
  );
  dom["toggle-puroks"].addEventListener("change", (e) => {
    toggleOverlayLayer(state.layers.puroks, e.target.checked);
    toggleOverlayLayer(state.layers.searchMarker, e.target.checked);
  });

  // Legend collapse toggle
  dom["legend-toggle"].addEventListener("click", () => {
    const isHidden = dom["legend-panel"].hidden;
    dom["legend-panel"].hidden = !isHidden;
    dom["legend-toggle"].setAttribute("aria-expanded", String(isHidden));
  });

  // Locator inset collapse toggle
  dom["locator-toggle"].addEventListener("click", () => {
    const collapsed = dom["locator-inset"].classList.toggle("is-collapsed");
    dom["locator-toggle"].innerHTML = collapsed ? "+" : "&minus;";
    dom["locator-toggle"].setAttribute("aria-label", collapsed ? "Expand locator inset" : "Collapse locator inset");
  });

  // Mobile sidebar drawer
  dom["sidebar-toggle"].addEventListener("click", openMobileSidebar);
  dom["sidebar-close"].addEventListener("click", closeMobileSidebar);
  dom["sidebar-backdrop"].addEventListener("click", closeMobileSidebar);

  // Banner actions
  dom["status-close-btn"].addEventListener("click", hideBanner);
  dom["status-retry-btn"].addEventListener("click", () => {
    if (typeof state.lastFailedRetryFn === "function") {
      const fn = state.lastFailedRetryFn;
      hideBanner();
      fn();
    }
  });

  // Search box & full keyboard combobox navigation
  dom["search-input"].addEventListener("input", handleSearchInput);
  dom["search-form"].addEventListener("submit", handleSearchSubmit);
  dom["search-clear"].addEventListener("click", () => {
    dom["search-input"].value = "";
    dom["search-clear"].hidden = true;
    closeSuggestions();
    state.layers.searchMarker.clearLayers();
    dom["search-input"].focus();
  });

  dom["search-input"].addEventListener("keydown", (e) => {
    const listOpen = !dom["search-suggestions"].hidden && state.suggestions.length > 0;
    if (e.key === "ArrowDown" && listOpen) {
      e.preventDefault();
      state.activeSuggestionIndex = (state.activeSuggestionIndex + 1) % state.suggestions.length;
      updateActiveSuggestionHighlight();
    } else if (e.key === "ArrowUp" && listOpen) {
      e.preventDefault();
      state.activeSuggestionIndex =
        (state.activeSuggestionIndex - 1 + state.suggestions.length) % state.suggestions.length;
      updateActiveSuggestionHighlight();
    } else if (e.key === "Escape") {
      closeSuggestions();
    }
  });

  document.addEventListener("click", (e) => {
    if (!e.target.closest(".search-wrapper")) closeSuggestions();
  });

  // Online / offline listeners
  window.addEventListener("offline", () => {
    showBanner("You are offline. Cached boundaries and local search still work.", "error");
  });
  window.addEventListener("online", () => {
    showBanner("Back online. Resuming map tiles and lazy boundary loading.", "info");
    setTimeout(hideBanner, 3200);
    if (state.regionsIndex.size === 0) {
      loadRegions().then(() => scheduleLazyLoad(true));
    } else {
      scheduleLazyLoad(true);
    }
  });

  // Collapse legend by default on narrow phone screens so map stays clear
  if (window.innerWidth <= 860) {
    dom["legend-panel"].hidden = true;
    dom["legend-toggle"].setAttribute("aria-expanded", "false");
  }
}

function updateActiveSuggestionHighlight() {
  const items = dom["search-suggestions"].querySelectorAll(".suggestion-item");
  items.forEach((el, idx) => {
    const selected = idx === state.activeSuggestionIndex;
    el.setAttribute("aria-selected", String(selected));
    if (selected) {
      dom["search-input"].setAttribute("aria-activedescendant", el.id);
      el.scrollIntoView({ block: "nearest" });
    }
  });
}

/* ============================================================================
   10. STARTUP SEQUENCE
   ============================================================================ */
document.addEventListener("DOMContentLoaded", async () => {
  try {
    cacheDomElements();
    initMap();
    wireUiEvents();

    // Helpful notice if opened directly via file:// (Nominatim Referer & local fetch need HTTP)
    if (window.location.protocol === "file:") {
      showBanner(
        "Tip: Serve this folder with a local web server (e.g., python -m http.server) so Referer headers and optional puroks.json work cleanly.",
        "info"
      );
    }

    // Kick off optional local puroks.json & national Regions layer in parallel
    await Promise.all([loadRegions(), loadLocalPuroks()]);
    scheduleLazyLoad(true);
  } catch (err) {
    console.error("Atlas startup error:", err);
    showBanner(`Map failed to initialize: ${err.message}`, "error");
  }
});
