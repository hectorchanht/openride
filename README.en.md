# OpenRide

**[繁體中文](README.md) | [English](README.en.md)**

Every journey begins with a plan.

Live: https://openride.dawnstudio.app/

Status: Planner v1 live 2026-12-06 · installable app (PWA) — the public home is now the standalone OpenRide app; Phase 2 (GTFS transit, live rideshare prices, trip sharing) not started.

Source: OpenRide brief in Dawn's records (2026-11-19). v1 scope: the journey-planning layer, not dispatch;
free open data only; Calgary-first, global by construction; one mobile-first PWA, one repo.

## What it does
- Place search (OpenStreetMap Nominatim) — on Enter / Plan only, ≤1 request a second, biased to Calgary.
- Drive / walk / bike routes side by side, time and distance (OSRM on the FOSSGIS servers, `routing.openstreetmap.de`).
- Rideshare fare estimate — a formula (`FARE` in `planner.js`), shown as a CAD range and labelled as an estimate,
  with one tap out to Uber / Lyft. Never shown as a quote.
- Home / Work / saved places and recent trips — stored on the device only (`localStorage`), one tap to re-plan.
- URL = state: `?from=lat,lon&fn=label&to=lat,lon&tn=label&mode=walk&lang=zh` — share a plan by sharing the link.
- Installable (manifest + service worker); the app shell opens offline, live data never comes from cache.
- Dawn Analytics (fleet PostHog module, anonymous, opt-out in the footer). Events carry no place names or coordinates.

No API keys, no per-call cost, no account.

## Files
- `index.html` — the app page + founding record (END GOAL / ROADMAP / STATUS), EN / 繁中.
- `planner.js` — planner core, pure logic (fare, URL state, Nominatim/OSRM URLs + parsers, recents). Runs in the page and in Node.
- `app.js` — DOM layer: fields, search, routing, map (Leaflet 1.9.4 from unpkg, SRI-pinned), saved places, language.
- `sw.js`, `manifest.webmanifest`, `icons/` — the installable app.
- `test.js` — seam tests.

## Tests
- `node test.js` — run by CI on every push; must pass before any deploy. Covers the planner core (fare floor and range,
  URL state round trip and rejection of bad values, Nominatim/OSRM URLs and parsers, throttle, deep links, recents),
  the PWA (manifest, real icon sizes, every service-worker shell file exists, no live data cached), page wiring
  (every element `app.js` touches exists, script order, SRI), analytics (fleet module, no places sent),
  the media card, END GOAL / ROADMAP / STATUS in EN + 繁中, and the status never drifts: the page's status pill,
  its STATUS paragraph and the Status line of both READMEs (README.md against the 繁中 pill, README.en.md against the EN
  pill) must agree.
- `node test.js --live` — after deploy: https://openride.dawnstudio.app/ serves exactly this repo's files
  (deployed == in GitHub), and Nominatim + OSRM (drive / walk / bike) answer with CORS open.

When work lands, update the status pill, the STATUS paragraph and the Status line of both READMEs in the same commit.

## Deploy
Cloudflare Pages serves https://openride.dawnstudio.app/ (no build step; the repo root is served as-is).
Push to deploy is `.github/workflows/deploy.yml`: on every push it runs `node test.js` (gate) →
`wrangler pages deploy . --branch <branch>` → on `main`, `node test.js --live` (retried 10 × 30 s). `main` = production;
any other branch = a Pages preview, never production. A daily run deploys nothing and only checks that production still
serves `main`, so drift turns the run red. `node test.js` asserts this gate order and that no step may fail quietly.

The workflow deploys only once the repo has the secrets `CLOUDFLARE_API_TOKEN` (Cloudflare Pages: Edit) and
`CLOUDFLARE_ACCOUNT_ID` from Hector's Cloudflare account (optional repo variable `PAGES_PROJECT`, default `openride`).
Until then nothing is deployed, the `--live` step stays red, and the live site stays on `0a9a2ac` (found 2026-12-10:
live index.html MD5 `525159c53fecab39d4c6cf694e37ab1c` = the founding page). Connecting the repo in the Pages dashboard
(production branch `main`, no build command, output dir `/`) also works; the `--live` step then checks that deploy.
If `--live` fails, the deploy is not done.
When a service-worker shell file changes, bump `VERSION` in `sw.js`.
