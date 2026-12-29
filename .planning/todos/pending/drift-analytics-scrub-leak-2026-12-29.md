---
created: 2026-12-29
source: .planning/audits/drift-2026-12-29.md (F6)
severity: medium
repo: hectorchanht/openride
---

# Analytics scrub() can send user text (fix in dawn-analytics)

A JSON.parse error message quotes its input. If that input holds a quoted string, the quote pairs split and the text between them is sent (test.js:591, sample `hunter2`). The canonical module has the same regex (browser/dawn-analytics.js:217), so every product that inlines it is affected. Fix it there, then inline the new version here.

## Done when
- The canonical repo has a test with this input and it passes.
- This repo inlines the fixed version.
- The matching `known()` calls are changed to `ok()` and `node test.js` passes.
