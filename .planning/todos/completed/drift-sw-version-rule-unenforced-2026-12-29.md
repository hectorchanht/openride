---
created: 2026-12-29
source: .planning/audits/drift-2026-12-29.md (F10)
severity: low
repo: hectorchanht/openride
---

# Nothing enforces the service-worker VERSION bump

README.en.md:59 says to bump `VERSION` when a shell file changes. Two index.html commits on 2026-12-10 did not. Either enforce it or drop it: online the shell is network-first, so first decide what the bump still buys.

## Done when
- A test fails when a `SHELL` file changes without a bump (for example a stored hash of the shell), or the rule is removed from both READMEs and sw.js with the reason.

## Closed 2026-12-29
The `SHELL_AT` check in test.js fails when a shell file changes without a `VERSION` bump (coverage-2026-12-29).
