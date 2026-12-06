# OpenRide

Every journey begins with a plan.

Live: https://openride.dawnstudio.app/

Status: Public home live 2026-12-01 · planner v1 built (2026-11-19); standalone app in development.

Source: OpenRide brief in Dawn's records (2026-11-19); planner content from the OpenRide Space.

## Tests
- `node test.js` — seam tests, run by CI on every push; must pass before any deploy.
  Media card (OG/Twitter tags, og.png 1200x630), END GOAL / ROADMAP / STATUS present in EN + 繁中,
  and the status never drifts: the page's status pill, its STATUS paragraph and this README's Status line must agree.
- `node test.js --live` — also checks https://openride.dawnstudio.app/ serves exactly this repo's files (deployed == in GitHub).

When work lands, update the status pill, the STATUS paragraph and the Status line above in the same commit.
