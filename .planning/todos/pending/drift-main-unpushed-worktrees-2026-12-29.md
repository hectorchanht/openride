---
created: 2026-12-29
source: .planning/audits/drift-2026-12-29.md (F13)
severity: low
repo: hectorchanht/openride
---

# Push local main and clear merged worktrees

Local `main` was 9 test-only commits ahead of `origin/main` on 2026-12-29. A push to main runs a production deploy, so check the test gate first. Seven coverage-burn worktrees under `.claude/worktrees/` are fully merged. There is no `.gitignore`.

## Done when
- `origin/main` equals local `main` and the deploy run is green.
- Merged worktrees with no live session and no uncommitted files are removed.
- `.gitignore` covers `.claude/worktrees/`.
