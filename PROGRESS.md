# Progress Log — EarnErer V3.2 (Clean Repository)

- **2026-12-14 (Faz 0):** Audited legacy repository, Actions runs, branches, non-expired artifacts, and confirmed `dogukanerer/earnerer` availability (HTTP 404).
- **2026-12-14 (Faz 1):** Implemented all 7 P1 hardening requirements:
  1. Cross-run persistent daily API quota & idempotency (`REUSED_VERIFIED_TODAY`), per-minute sliding-window rate limit, bounded exponential retry/backoff, 403/429 immediate abort.
  2. Live `manifest.json` SHA-256 bootstrap continuity + explicit `FEED_STALE` / `DEGRADED` / `UNAVAILABLE` states (zero silent seed fallback).
  3. Transport HTTP 200 vs UTC data freshness threshold (`freshness_max_lag_days: 2` -> `FEED_STALE`), documented zero DefiLlama dependency for `txcount` & `daa`.
  4. Persistent `sources/policy.json` `killSwitch` + per-source `enabled` + full permission checks + complete stripping across `network.json`, `earnerer.json`, `history.json`, `brief.json`, `api/v3/*`, and `atom.xml` + field-level provenance validator.
  5. Corrected 7d/30d DAA to arithmetic daily averages (`7d Avg DAA` / `30d Avg DAA`, `notUniqueAddresses: true`) across adapter, API v3, EN/TR UI, tooltips, brief, and `atom.xml`.
  6. Full brand/URL/license separation (`MIT` + `DATA_LICENSE.md` + `NOTICE` + `CC BY 4.0`, zero legacy brand strings, `https://dogukanerer.github.io/earnerer/`).
  7. Immutable `dist/` + `dist/manifest.json` + independent Python, JS, and Playwright E2E regression tests.
- **2026-12-14 (Faz 2):** Built zero-history clean local git repository ready for Approval Gate 1.
