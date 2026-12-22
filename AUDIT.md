# Audit Log — The Philippines Interactive Atlas

> **Honesty note:** In this sandbox environment, outbound network access and localhost socket binding between processes are blocked, and `lighthouse`, `playwright`, `selenium`, and `@axe-core/cli` are not installed globally (`python`, `node`, `npm`, `npx`, Chrome, and Edge are installed on the host). Therefore Phase 0 below records **complete static-code verification** of [map.html](map.html), [map.css](map.css), and [map.js](map.js) plus exact **runtime gaps** awaiting your permission to run outside the sandbox (or your manual browser capture). No metrics, hashes, or API responses are fabricated.

---

## Phase 0 — Baseline (No Code Changes to `map.html`, `map.css`, `map.js`)

**Date:** 2026-12-22
**Files read fully:** `map.html` (360 lines), `map.css` (1,450 lines), `map.js` (2,384 lines).

### Environment Check
- `python`: `C:\Users\injil\AppData\Local\Programs\Python\Python314\python.exe`
- `node` / `npm` / `npx`: `C:\Program Files\nodejs\`
- Chrome & Edge: both installed (`C:\Program Files\Google\Chrome\Application\chrome.exe`, `C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`)
- `lighthouse`, `playwright`, `selenium`, `axe`: not installed globally (`npm list -g --depth=0` is empty)
- Sandboxed loopback HTTP test (`python -m http.server 8765` + `Invoke-WebRequest`): timed out — live serving and browser checks require running outside the sandbox with your permission.

### Pending Baseline Measurements (Not Yet Collected)
- Lighthouse (mobile & desktop: Performance, Accessibility, Best Practices, SEO) — **pending**
- axe accessibility scan — **pending**
- Network stats (requests & KB) on first load and zoomed into **`[my barangay]`** — **pending (please provide `[my barangay, city, province]`)**
- Screenshots at `1920×1080`, `1366×768`, and `390×844` — **pending**
- Live Photon / Nominatim JSON responses to confirm OSM tag values for Philippine admin boundaries — **pending**
- Exact `faeldon/philippines-json-maps` commit SHA, confirmed `country/lowres/` path, and real SRI hashes for Leaflet `1.9.4` + pinned `topojson-client` — **pending**
- Live check of Esri World Imagery tiles at zoom 18–19 in Philippine urban/rural areas — **pending**

---

### Verification Table: F1–F16

| ID | Confirmed? | Evidence (file & line numbers) |
| --- | --- | --- |
| **F1 (P0)** | **Confirmed (static)** | `map.html:11-14` (`leaflet.css`), `map.html:352` (`leaflet.js`), `map.html:354` (`topojson-client@3` unpinned) all lack `integrity` and `crossorigin`. `map.js:76-78` loads boundaries from moving `@master` / `/master/`. Hashes & commit pin require downloading real files (pending network approval). |
| **F2 (P0)** | **Confirmed (static)** | `map.html:1-18`: no `<meta http-equiv="Content-Security-Policy">`. Deployment headers (`frame-ancestors`, `X-Content-Type-Options`, HSTS, etc.) cannot be set via `<meta>` and need documentation (or `_headers`, ask first). |
| **F3 (P0)** | **Confirmed (math & code)** | `map.js:24-36` sets `MIN_ZOOM: 5` with `MAX_BOUNDS: [[2.5, 112.5], [23.0, 130.5]]` (18° longitude wide). On wide viewports (`1366px`, `1920px`), zoom 5 displays far more than 18° of longitude, so `maxBoundsViscosity: 1.0` cannot prevent showing outside the Philippines. Must compute `minZoom` dynamically with `map.getBoundsZoom(CONFIG.MAP.MAX_BOUNDS, true)` on load and `resize`. |
| **F4 (P0)** | **Confirmed (static); live API pending** | `map.js:1793-1810`: `classifyOsmPlace` falls back to `return "barangay";` (line 1809). Does not inspect `osm_value === "administrative"` or `admin_level`, does not filter out non-place POIs/streets/shops, and does not label unknown places `"Place"`. Real Photon/Nominatim responses must be checked before finalizing rules. |
| **F5 (P0)** | **Confirmed (static)** | `map.js:2146-2180`: `findMatchingLoadedPolygon` checks `entry.bounds.contains(latlng)` (rectangular bbox, not true point-in-polygon) and bidirectional substring matching (`entryNorm.includes(targetNorm) \|\| targetNorm.includes(entryNorm)`). Ignores parent city/province/region chain completely. |
| **F6 (P0)** | **Confirmed (static)** | `map.js:111` sets `MAX_BARANGAY_FILES_PER_PAN: 6`; `map.js:968` slices `visibleMunisAll.slice(0, 6)`. Any 7th+ municipality in view at zoom 12+ is skipped. (Addressed in Phase 3 alongside I3.) |
| **F7 (P0)** | **Confirmed (static)** | `map.html:47-51` hardcodes `7,641`, `36,289 km`, `~300,000 km²`, `Mt. Apo (2,954 m)` with no citations. `map.html:338-347` and `map.js:813-819` hardcode `2018-02-09`, `2024-04-01`, `NIR Region XVIII`, `EO 91/2025`, `BARMM SGA`, and infer layout strictly from `count === 17` vs `>= 18`. Web search corroborated NAMRIA's `7,641` islands / `36,289 km` coastline, Mt. Apo `2,954 m`, RA 12000 (NIR, June 2024), and EO 91 (July 30, 2025), and noted both `300,000 km²` (rounded PSA) and `298,170 km²` (digital land total) — all still need primary PSA/NAMRIA/Lawphil citations or removal/labeling. |
| **F8 (P1)** | **Confirmed (static)** | `map.js:972-977` triggers `showBanner("Showing barangays for the 6 nearest cities/towns…", "info")`. `showBanner` (`map.js:420-430`) has no auto-dismiss timer, and `runLazyLoad` (`map.js:908`) returns early at zoom 5–6 without clearing the banner. |
| **F9 (P1)** | **Confirmed (static)** | `map.js:856-880` stores a promise tied to caller A's `AbortSignal` inside `state.inFlight`. If caller B runs `runLazyLoad()` (`map.js:915-918`), it aborts caller A's controller, then any concurrent caller receiving `state.inFlight.get(cacheKey)` receives the aborting promise and rejects with `AbortError`, leaving the area unloaded with no automatic retry. |
| **F10 (P1)** | **Confirmed (static); Esri live check pending** | `map.js:60-66` & `513-520`: `CONFIG.TILES.terrain.maxZoom = 17` without `maxNativeZoom: 17`. Because map `MAX_ZOOM` is `19`, OpenTopoMap tiles stop rendering at zooms 18–19. Esri World Imagery deep-zoom behavior in PH areas needs live check. |
| **F11 (P1)** | **Confirmed (static)** | `map.js:154-199` & `670-725`: all 18 water labels, 3 island labels, and 17 reference city markers with text render at every zoom level (5–19) with no zoom gating or collision hiding. Base map labels add further clutter / non-English scripts. Note: CARTO Positron/Voyager now **requires an API key** (free tier: 5M req/mo non-commercial, `© OpenStreetMap contributors, © CARTO`), and modern Esri basemaps also require an ArcGIS API key. |
| **F12 (P1)** | **Confirmed (static)** | (1) `map.js:1508` puts `role="listitem"` directly on `<button>` inside `role="list"` (`map.html:180`), overriding button semantics. (2) `map.html:127-137` + `map.js:2243-2246`: base map `role="radio"` buttons lack Arrow-key navigation and roving `tabindex`. (3) `map.html:103-112` + `map.js:2225-2235`: mobile drawer lacks focus trap, `Escape` close handler, focus move on open, and focus return to `#sidebar-toggle` on close. |
| **F13 (P2)** | **Confirmed (static)** | `map.js:181-199`: `REFERENCE_CITIES` hardcodes region strings (e.g., `"NIR / Region VI"`, `"NIR / Region VII"`), risking staleness against the loaded boundary dataset. |
| **F14 (P2)** | **Confirmed (static)** | `map.js:1164-1170` removes the previous resolution's `geoLayer` and creates new `L.Polygon` layers when swapping `lowres` ↔ `medres` at zoom 9, leaving `state.selectedLayer` detached and losing the highlight. Must re-apply highlight by `state.selectedMeta.psgc` after rendering. |
| **F15 (P2)** | **Confirmed (static)** | `map.css:54-62`: `html, body { height: 100%; }` instead of `height: 100%; height: 100dvh;`, which can clip the footer on mobile browsers with dynamic toolbars. |
| **F16 (P2)** | **Confirmed (static)** | `map.js:218`, `801`, `868`: `state.geojsonCache` is an unbounded `Map` (no LRU eviction). `map.js:554-557`: `mousemove` writes `dom["coords-display"].textContent` directly without `requestAnimationFrame` throttling. |

### Secondary Static Observations (for Phases 2–4)
- **R10 confirmed:** `map.js:517` sets `crossOrigin: true` on all tile layers even though tiles are standard `<img>` elements (not canvas-exported).
- **I6 confirmed (static):** Multiple CSS sizes fall below 12 px (`0.64rem–0.74rem` ≈ 10.2–11.8 px) and HUD/icon buttons are `34–36 px` (< 44 px touch target). Actual contrast scores await axe/Lighthouse.
- **I7 confirmed (static):** `.region-list` (`map.css:491-497`) uses `max-height: 205px; overflow-y: auto;` inside scrollable `.atlas-sidebar` (scroll-inside-scroll), sorted alphabetically instead of north-to-south, showing PSGC codes.

### Runtime Screenshot Evidence (User-Provided, 2026-12-22)
Source: uploaded desktop screenshot (`Terrain Relief` / OpenTopoMap, zoom 5, cursor at `21.3126° N, 95.2900° E`, search box `"Caba"`, selected area `"Bagulin"`).

- **F3 confirmed visually:** Map renders Myanmar, Thailand, Laos, Vietnam, Malaysia, Brunei, Singapore, Taiwan, and Palau at Zoom 5 (`95.2900° E`).
- **F8 confirmed visually:** Banner `"Showing barangays for the 6 nearest cities/towns to keep the map fast. Zoom in closer for more."` remains visible at Zoom 5.
- **F11 confirmed visually:** Severe label overlap (`Vigan CityTuguegarao City`, `Iloilo`/`Bacolod`/`Cebu`/`VISAYAS`/`SIBUYAN SEA`, `Cagayan de Oro`/`Iligan`/`BOHOL SEA`/`MINDANAO`, `West Philippine Sea` overlapping Luzon, crowded graticule tags `118°E–126°E`), plus non-Latin neighboring-country labels from OpenTopoMap tiles (Burmese, Thai, Lao, Arabic/Malay script).
- **Live dataset confirmed working:** Header shows `18 Regions`, sidebar shows `18 loaded`, including **Negros Island Region (NIR) `1800000000`**, **BARMM `1900000000`**, **CAR `1400000000`**, **MIMAROPA `1700000000`**, **NCR `1300000000`**, **Region I `100000000`**.
- **Bonus bug found (CSS):** Desktop header erroneously displays the mobile `☰` hamburger button because `map.css:404` (`.icon-btn { display: inline-flex; }`) overrides `map.css:135` (`.mobile-only { display: none; }`) with equal specificity. Will fix in Phase 2 (alongside layout/drawer cleanup) unless requested in Phase 1.
- **Visual clutter items confirmed:** `R1` (locator inset red rectangle fills almost the whole box), `R2` (compass rose), `R3` (`300 mi` imperial scale bar), `R4` (hypsometric bar), `R5` (header stat pills), `R6` (graticule labels), `R7` (minor water labels), `R8` (PSGC codes in region list), `R11` (long footer text), `I7` (scroll-inside-scroll region list clipping `Selected Area: Bagulin`).

### Phase 0 Decisions Needed From User
1. **Live baseline run permission:** May I run a temporary local HTTP server + headless Chrome (outside sandbox, with network) to capture Lighthouse/axe/network/screenshots and fetch real SRI hashes, pinned `faeldon` commit SHA, and sample Photon/Nominatim responses? (Note: installing `lighthouse`/`@axe-core/cli` via `npx` downloads packages temporarily.)
2. **`[my barangay, city, province]`:** Please supply your test barangay, city, and province for Phase 0 zoom stats, A7 15-place PSGC spot-check, and Phase 5 verification.
3. **Cleaner base map option (F11):** Keep only **OSM + OpenTopoMap + Esri World Imagery** (no API keys), or should we prepare a slot for **CARTO Positron / Voyager** (free tier up to 5M non-commercial req/mo, **requires your own free CARTO API key**, attribution `© OpenStreetMap contributors, © CARTO`)?
4. **Future extra files (Phase 3 / Phase 4 — NOT created yet):** Confirm later whether you approve creating `data/` (local search index + self-hosted compressed boundaries), `README.md`, and `_headers` (deployment CSP/cache headers).

### Phase 0 Output Summary
- **Files changed:** Created `AUDIT.md` only (`map.html`, `map.css`, and `map.js` untouched).
- **How tested:** Full static line-by-line audit of all 3 files + sandboxed loopback probe + official-source web checks for F7 & CARTO/Esri terms.
- **Risks:** Runtime issues that only manifest in a real browser (actual Lighthouse/axe scores, Esri zoom 18–19 coverage, exact Photon/Nominatim payloads, exact `faeldon` file paths & commit SHA) remain unverified until live testing runs.
- **Next step:** Wait for user approval & answers above before running live baseline measurements or starting Phase 1.
