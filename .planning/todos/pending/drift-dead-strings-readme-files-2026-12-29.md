---
created: 2026-12-29
source: .planning/audits/drift-2026-12-29.md (F14)
severity: low
repo: hectorchanht/openride
---

# Remove dead strings and complete the README file list

Unused: `searching`, `setHome`, `setWork`, `save` in both languages (app.js:12, :20, :28, :36) and CSS `.sr` (index.html:124). test.js:2 still says "founding-page". The READMEs do not list `test-app.js`, `platform-stores.json` or `.deploy-gate.json`, and do not explain KNOWN BUG lines.

## Done when
- The unused items are gone, and `VERSION` in sw.js is bumped.
- Both READMEs list the files and say what KNOWN BUG means.
- `node test.js` passes.
