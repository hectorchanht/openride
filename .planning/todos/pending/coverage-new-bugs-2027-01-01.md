---
created: 2027-01-01
source: .planning/audits/coverage-2027-01-01.md (D20-D21)
severity: low
repo: hectorchanht/openride
---

# Two bugs found by the 2027-01-01 coverage pass

- **Service worker VERSION not bumped** (sw.js). Commit 51902d4 changed index.html without it.
- **No color-scheme when storage is blocked** (theme script in index.html). Fix in `@dawn-studio/theme`, then inline the new build.

## Done when
- `VERSION` is bumped and recorded in `SHELL_AT` (test.js), and the `SHIPPED_UNBUMPED` branch there is removed.
- The theme `known()` call in test.js is changed to `ok()`, and `node test.js` passes.
