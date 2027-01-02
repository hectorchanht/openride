---
created: 2026-12-29
source: .planning/audits/drift-2026-12-29.md (F1)
severity: medium
repo: hectorchanht/openride
---

# Editing a start or destination after planning breaks the results

Typing in a field sets that end to null (app.js:136) but leaves the old results on screen. After that:
- tapping a mode, or switching language, throws in `renderFare` (app.js:231);
- Retry throws in `routeUrl` and leaves the skeleton up (app.js:177);
- an edit while routing drops the answers and leaves skeletons for good (app.js:183).

One cause: the results read `st.from` / `st.to` live. Keep the planned pair with the routes, or hide the results on edit.

## Done when
- The four cases at test-app.js:432, :437, :444 and :534 are fixed.
- The matching `known()` calls are changed to `ok()` and `node test.js` passes.
