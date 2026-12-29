---
created: 2026-12-29
source: .planning/audits/coverage-2026-12-29.md (D16-D19)
severity: medium
repo: hectorchanht/openride
---

# Four bugs found by the 2026-12-29 coverage pass

- **Opt-out button dead when storage is blocked** (index.html, `lbl()` in the OpenRide analytics wrapper). `lbl()` reads `localStorage` without a guard and throws before the click handler is attached. The label still says "turn off", the tap does nothing, events keep going out. Privacy, so first.
- **No time limit on route requests** (app.js `routeMode`). A server that accepts the request and never answers leaves skeletons, a busy Plan button and no Retry until the browser gives up.
- **No time limit on place search** (app.js `search`). Same effect on the result list.
- **Two aria-labels stay English in 繁中** (index.html: "Journey planner", "Map").

## Done when
- Each is fixed, its `known()` call in test.js / test-app.js is changed to `ok()`, and `node test.js` passes.
- `VERSION` in sw.js is bumped and recorded in `SHELL_AT` (test.js) in the same commit.
