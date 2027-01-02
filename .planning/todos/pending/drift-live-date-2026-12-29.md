---
created: 2026-12-29
source: .planning/audits/drift-2026-12-29.md (F4)
severity: medium
repo: hectorchanht/openride
---

# Check the public "live 2026-12-06" date

The pill, ROADMAP, STATUS and both READMEs say the planner went live on 2026-12-06. The README also records that on 2026-12-10 the site still served the founding page, and the first green deploy of main was 2026-12-24 21:19 UTC. Confirm against the Cloudflare Pages deployment history first.

## Done when
- The date is confirmed or corrected in the pill, ROADMAP, STATUS paragraph and both READMEs, EN and 繁中, in one commit.
- `node test.js` passes.
