---
created: 2026-12-29
source: .planning/audits/drift-2026-12-29.md (F3)
severity: medium
repo: hectorchanht/openride
---

# README deploy section describes a state that has ended

README.en.md:47-57 and README.md:46-56 say nothing is deployed and the site stays on `0a9a2ac`. Deploys have been green since 2026-12-24. They also show `wrangler pages deploy .` and suggest connecting the repo in the Pages dashboard, which would skip the deploy gate.

## Done when
- Both READMEs describe test, then deploy gate, then deploy of the gated set, then `--live`.
- The "until then" text and the dashboard route are gone.
- `node test.js` passes.
