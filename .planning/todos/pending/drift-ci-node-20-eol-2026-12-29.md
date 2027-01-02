---
created: 2026-12-29
source: .planning/audits/drift-2026-12-29.md (F11)
severity: low
repo: hectorchanht/openride
---

# CI runs on Node 20, past end of life

test.yml:10 and deploy.yml:26, :45 use Node 20; local runs use v26. `test.yml` also repeats the test job that deploy.yml runs on every push.

## Done when
- Workflows use a supported LTS and CI is green.
- `test.yml` runs only where deploy.yml does not (pull requests), or the reason to keep both is written down.
