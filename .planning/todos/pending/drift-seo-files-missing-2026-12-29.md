---
created: 2026-12-29
source: .planning/audits/drift-2026-12-29.md (F12)
severity: low
repo: hectorchanht/openride
---

# Add robots.txt, sitemap.xml and structured data

All are absent, and both URLs currently return the home page (see `drift-soft-404-2026-12-29`).

## Done when
- `/robots.txt` and `/sitemap.xml` answer with the right content type and are in `LIVE_FILES`.
- index.html carries valid `application/ld+json` for the app.
