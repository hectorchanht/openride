---
created: 2026-12-29
source: .planning/audits/drift-2026-12-29.md (F9)
severity: low
repo: hectorchanht/openride
---

# platform-stores.json is served publicly

https://openride.dawnstudio.app/platform-stores.json answers 200 with internal tool paths and canon references (no secrets). `.deploy-gate.json` excludes only the two test files.

## Done when
- The file is in `exclude`.
- test.js fails when a shipped file is neither in `LIVE_FILES` nor excluded.
- The platform-separation gate still finds the file in the repo.
