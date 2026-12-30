# Project Profile

## Identity
- Project name: Map Tools
- Repository URL: https://github.com/bokoboss/map-tools
- Live app: https://bokoboss.github.io/map-tools/ (GitHub Pages, branch `main`, root)
- Primary local checkout: `C:\MyRD\map-tools`. Check the active workspace path, branch, HEAD and working tree before editing. Separate clones can share a branch name and still contain different uncommitted changes.
- Primary branch: `main`
- Product: traffic survey planning (TMC / MB / UT / PC / OD), turning counts, routing, GIS exchange and report maps

## History and current baseline
- 2025-07: original Gemini-built single-file Leaflet tool (commit `5f48235`).
- 2026-08: v2 rewrite (Vite / TypeScript / Project Schema v2) reached B4 2D acceptance but was never deployed; C4.1 3D Preview was next. v2 is paused and archived on branch `archive/v2-vite` (head `e578c46`), including its docs, tests and fixtures.
- 2026-11-27: the original tool was restored and extended (PRs #19–#23), then made the main app at the repository root. `/classic/` redirects to the root.
- Accepted runtime: the static app at the root (`index.html`, `script.js`, `style.css`).

## Technology stack
- Static HTML/CSS/JavaScript, no build step. Libraries load from CDNs.
- Map: Leaflet 1.9.4 + Leaflet.draw 1.0.4 (the only drawing/editing engine)
- Optional vector basemaps: maplibre-gl 5.24.1 + @maplibre/maplibre-gl-leaflet 0.1.4, OpenFreeMap + VersaTiles styles (no API key), loaded only when chosen; no CARTO tiles (they now require a key)
- Styling: precompiled Tailwind CSS 3.4.17 in `assets/tailwind/tailwind.min.css`, Phosphor Icons 2.1.1, `style.css` and Sarabun (Google Fonts, loaded with `crossorigin="anonymous"` so exports can embed it)
- Export: modern-screenshot 4.7.0 for paper-size PNG; html2canvas 1.4.1 for screen export and as fallback
- Colour picker: iro.js 5.5.2. Both iro.js and html2canvas use Subresource Integrity (SRI).
- On demand: Proj4js 2.15.0 for UTM, ExcelJS 4.4.0 for TMC workbooks, JSZip 3.10.1 for batch PNG exports and pdf-lib 1.17.1 with @pdf-lib/fontkit 1.1.1 for PDF downloads. PDF search uses the bundled `assets/fonts/Sarabun-Regular.ttf` under the SIL Open Font License in `assets/fonts/OFL.txt`. Valhalla supplies routes and isochrones.
- Tests: Playwright 1.62.1 (Chromium) scripts in `tests/e2e/`, Node 22 in CI

## Standard commands
### Local run
```text
python -m http.server 8000 --bind 127.0.0.1
```
Then open http://localhost:8000/

### Full validation
```text
cd tests/e2e
npm install
npx playwright install chromium
npm test
```
`npm test` serves the repository root on 127.0.0.1:8765 and runs suites `01`–`53` in order. Each run creates its own `tests/e2e/.output/run-*` directory. Keep screenshots, demonstration files and review exports under `output/` out of commits.

## Architecture / invariants
- One page, one script. Leaflet layers (`markers`, `drawnItems`) and survey state use `serializeProject()` / `loadProject()` for files, autosave and undo/redo. File and autosave reads go through `openSavedProject()` to guard against unrelated JSON and roll back incomplete loads.
- Project file format v2: `markers[]` (labelText, markerColor, pointType, code, latlng, radii) and `shapes[]` (text, arrow, circle, geojson). `drawnShapes` GeoJSON is also written for GIS use. Files from the original tool (no `shapes`) must still open, with arrows re-paired.
- Survey point types and code prefixes live in `SURVEY_TYPES`; both TMC types share numbering.
- Optional `pinId` links a pin and its TMC diagram across scenarios, independently of editable codes. A unique legacy TMC pin and unlinked diagram can be matched by coordinates. Moving the pin preserves counts and offsets.
- Decode delimited point, flow and TMC files as strict UTF-8 first, falling back to Windows-874 for legacy Thai tables.
- Optional `survey` data includes layer visibility, pin locking, traffic flows, stored routes, TMC diagrams, movement colors, balance checks, scenarios, saved views and the embedded plan. Existing v2 files without these fields must open.
- Keep TMC movement indices stable for existing four-arm data. Distinguish zero from a blank count. A scenario has its own counts and flows. Saved report views may override the layout without moving the survey coordinates. The optional `survey.legendLayout` and `views[].legendLayout` store placement, style, entry order and captions. Frame counts use geographic anchors.
- TMC `excluded` holds numeric movement slots. Excluded movements retain raw counts but do not draw arrows, contribute to flow totals or count as missing. Flag positive counts on these movements. Audit only explicit directed balance links. Scenario comparisons require matching geometry, coordinates, directions and ID. Compare only complete base counts for the requested period. A zero baseline has no percentage change.
- A per-diagram `layoutLocked` flag protects size and pixel offsets independently of the automatic layout preference. The map and saved views retain optional `layout.vectorStyle` overrides. Restore original provider layers and credits when resetting or switching maps.
- All user, file, geocoder and CSV text is escaped before it reaches HTML.
- Only send coordinates to Nominatim when the user explicitly requests the address for that point. Opening a menu, copying coordinates and placing a pin must not initiate reverse geocoding.
- In all-point and filtered CSV downloads, protect formula-like point codes and labels as text without changing numeric coordinates, radii or stored point data.
- Only one untouched general pin can carry `searchResult: true` across autosave, JSON or undo. Never infer that status from legacy text or colours. Preserve saved, dragged, linked and annotated pins on later searches.
- The browser preference `map-tools-classic:basemap` stores the last explicit selection separately from project data. Validate it before restoring. Saved views and temporary export layers must leave this preference intact.
- Autosave key `map-tools-classic:autosave` in localStorage. Retry failed writes and preserve unreadable backups on startup. The latest unreadable original is copied to `map-tools-classic:autosave:recovery` before replacing it with a new project. The report template uses a separate key, `map-tools-classic:report-template`.
- Large autosaved plan images use the `plans` object store in the IndexedDB database named after the autosave key. Publish `survey.plan.imageKey` only after the transaction commits. Resolve it only during browser recovery. Downloaded JSON always embeds the complete `src`.
- Use Web Locks where available to keep one autosave writer per origin. Compare the stored value with the last read or successful write before replacing or clearing it. On conflict, pause automatic writes until reload and allow a JSON download of the current tab.
- Undo/redo uses whole-project snapshots (100 steps, in memory only).
- Paper export resizes the map container onto the on-screen frame, captures, then restores the exact view (`setView … reset: true`).
- Vector basemaps need `preserveDrawingBuffer`; paper export temporarily raises the MapLibre pixel ratio and restores it.

## Protected behavior
- Pins with multiple radius rings, colours, drag, labels; drawing tools (line, polygon, rectangle, circle, arrow, text with rotation); search; measurements.
- Save/open round trip of every feature type, plus opening original-format files.
- Survey types, auto codes, legend (included in exports), CSV export/import round trip, KML export.
- Quick pin mode, optional names, undo/redo, autosave restore.
- Full-screen export ("เต็มจอ") uses viewport pixels. Paper PNGs use the selected print density. Check visible pins, labels, TMC diagrams and numbered badges for clipping and overlap before capture. Respect manual layout locks when arranging on zoom. Restore the map, history and autosave after export or cancellation. Apply temporary layout changes to the main map only on explicit request.
- Preview CSV, TSV and XLSX TMC updates before applying. Blanks keep existing values by default, explicit zero is data, and omitted columns are preserved. Keep directed movements distinct and restore scenarios and saved views. Batch exports must retain image order and restore project state on failure or cancellation. PDF previews share the final page images. A4 and A3 use the selected paper size and orientation. Pixel and screen views fit onto A4. Comparison sheets are landscape. Keep the selectable Thai text layer aligned with the visible report, independent of later changes to the map. Named report templates are local to the browser.

## Important paths
- App: `index.html`, `script.js`, `style.css`
- Old-link redirect: `classic/index.html`
- User guide (Thai): `docs/APP_GUIDE.md`
- Browser tests: `tests/e2e/` (`run.mjs`, `toolbar.mjs`, `fixtures/`). Suites 01–08 cover core mapping and basemaps, 09–15 cover survey data, GIS, reporting and routing, 16–24 cover TMC, scenarios, mobile controls and export layouts, 25–28 cover TMC entry and totals, legend placement, basemap fading and pre-export review, 29–31 cover legend content, TMC import review and PDF reports, and 32–36 cover scenario comparison, movement audits, vector styling, searchable sheets and aligned diagrams. Suites 37–40 exercise the main tools, site plans, survey panels, export cancellation, scenarios and project recovery through the UI.
- Suite 41 covers delimited traffic counts, untrusted radius IDs and cross-tab autosave conflicts.
- Suites 42–45 cover TMC pin movement, Thai tables, large plan recovery and the browser layout count for 400 labels.
- Suites 46–47 check basemap recovery, storage and WebGL failures, stale layer requests and the lifecycle of temporary search pins. Suite 34 also checks restored vector styling and lazy loading after the user switches back to raster.
- Suites 48–50 cover MB symbol consistency, draft protection, pin movement, text and shape actions, keyboard and touch controls, compact export and ambiguous search results.
- Suites 51–53 cover explicit reverse geocoding, spreadsheet-safe point exports, local CSS and matching SRI hashes for pinned libraries.
- Engineering workflow docs: `docs/development/`
- v2 source and docs: branch `archive/v2-vite`

## Validation matrix
| Gate | Command / Method | Required |
|---|---|---|
| Syntax | `node --check script.js` | Yes |
| Browser suites | `cd tests/e2e && npm test` | Yes |
| Exported image review | review a paper-size PNG and rendered PDF pages for icons, labels, legend, page size and numbering | For export changes |
| Survey workflow | compare individual movements and totals after export and re-import, verify zero and blank handling | For traffic data changes |
| CI | `.github/workflows/ci.yml` | Yes |
| Diff hygiene | `git diff --check` | Yes |

## Git / release policy
- Bounded feature branches (`feat/…`, `fix/…`, `chore/…`), one objective per PR, merged by the owner.
- Merging to `main` deploys to GitHub Pages directly.
- GitHub Pages serves files with `Cache-Control: max-age=600`. Bump the `?v=` value on `style.css` and `script.js` in `index.html` in every PR that changes them, so returning visitors get matching files right after deploy.
- When Tailwind classes change, regenerate the checked-in CSS with the pinned command in README and update its cache version. Keep the stylesheet after `style.css` to preserve the cascade. The static site needs no deployment build.

## Current known limitations / risks
- Depends on external CDNs, tile providers (OSM, Esri, OpenTopoMap, OSM France), OpenFreeMap, VersaTiles, Nominatim and Valhalla. Tests need network access. Routing suites intercept Valhalla, so they do not prove service availability.
- Browser storage is scoped to the browser and origin. Restricted storage or exhausted quotas can still prevent autosave. Download a project JSON for a portable backup.
- Raster basemaps are upscaled in high-DPI exports; vector basemaps stay sharp.
- Vector basemaps need WebGL.
- Undo history is lost on reload.
- Not yet checked on a real device beyond automated Chromium runs.
