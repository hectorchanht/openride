---
created: 2026-12-29
source: .planning/audits/drift-2026-12-29.md (F7)
severity: low
repo: hectorchanht/openride
---

# Damaged saved data stops the app at boot

`lsGet` (app.js:50) handles bad JSON but not the wrong shape. A recent list holding null (app.js:265) or favourites that are not a list (app.js:250) throws during boot. Validate on read, once, with the existing `validPlace`.

## Done when
- Bad entries are dropped and the app boots.
- The matching `known()` calls are changed to `ok()` and `node test.js` passes.
