---
created: 2026-12-29
source: .planning/audits/drift-2026-12-29.md (F8)
severity: low
repo: hectorchanht/openride
---

# Eight small confirmed bugs that only the test output mentions

- Retry button nested inside the mode button (test-app.js:126)
- Plan button released while a newer plan is still routing (:154)
- Late search answer replaces newer typing (:525)
- Coordinates-only link is geocoded as text on Plan (:541)
- Unnamed recent trip leaves both fields blank (:546)
- "Saved" label sticks after a second tap (:553)
- `fmtDistance` shows "1000 m" for 995 to 999 and "10.0 km" for 9950 to 9999 (test.js:218, :219)

## Done when
- Each is fixed, or closed with a reason.
- The matching `known()` calls are changed to `ok()` and `node test.js` passes.
