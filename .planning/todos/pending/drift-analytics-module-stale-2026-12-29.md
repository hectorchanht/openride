---
created: 2026-12-29
source: .planning/audits/drift-2026-12-29.md (F5)
severity: medium
repo: hectorchanht/openride
---

# Update the inlined Dawn Analytics module from 1.3.0 to the canonical version

index.html:287 is 1.3.0; canonical is 1.5.0. test.js:160 pins 1.3.0 and the session tests expect `duration_bucket`, which 1.5.0 replaced with `duration_s`. Read the 1.4.0 and 1.5.0 notes for the config lines before inlining.

## Done when
- `node /Users/muse/repos/dawn-analytics/scripts/check-inline.mjs index.html` exits 0.
- The privacy tests in test.js still pass against the new version.
- `VERSION` in sw.js is bumped in the same commit.
