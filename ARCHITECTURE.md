# Architecture — EarnErer V3.2

## 1. Persistent Policy & Kill Switch (`sources/policy.json`, `scripts/policy.py`)
- Default decision is strictly `DENY`.
- Persistent kill switch (`killSwitch: true` or per-source `enabled: false`) is stored in versioned `sources/policy.json` so subsequent normal deploys never silently re-enable a disabled source.
- Every permission flag (`enabled`, `redistribution_permitted`, `attribution_required` + `attribution_text` + `license_uri`, `permissions.{ingest,store,transform,publish,export}`, `allowed_metrics`, `allowed_hosts`, `allowed_endpoints`, `next_human_review_date`) is validated before any socket opens.
- When disabled or revoked, the pipeline strips all current metrics, 90d historical series, derived windows, `history.json` numeric entries, `api/v3/network.json` metrics, `brief.json` claims, and `atom.xml` network items while preserving EarnErer's own original curated routes and project register.

## 2. Cross-Run Daily API Quota & Live SHA-256 Continuity (`scripts/http_client.py`, `scripts/pipeline.py`)
- On automation runs, `update.py --live-url https://dogukanerer.github.io/earnerer/` fetches live `manifest.json`, verifies its canonical `manifestHash`, and verifies exact SHA-256 digests of live `data/earnerer.json`, `data/network.json`, and `data/history.json`.
- **Cross-run daily quota (<=1 normal refresh/UTC day):** If the SHA-256-verified live snapshot already refreshed `growthepie` on `today_utc` with `FEED_VERIFIED` and `--force-refresh` is not passed, the pipeline reuses it with `0` external API calls (`quotaDecision: "REUSED_VERIFIED_TODAY"`).
- **Per-minute rate limiting & fault handling:** Sliding 60-second window (`<= 8 req/min`), 0.5s sequential spacing, 15s timeout, bounded exponential backoff on 5xx/network errors, immediate abort on 403/429 recording `Retry-After`, `_NoRedirectHandler`, and 2 MB cap.
- **No silent seed fallback:** If live verification fails and upstream fails, status is explicitly marked `UNAVAILABLE` or `DEGRADED` (`FEED_STALE` when reusing bounded live cache <=72h) — never `FEED_VERIFIED`.

## 3. Transport vs. Freshness & Metric Accuracy (`scripts/adapters/growthepie.py`)
- HTTP 200 alone does not yield `FEED_VERIFIED`: payload must be non-empty, schema-valid, free of future/negative/conflicting rows, and `latestCompleteDay` lag must be `<= freshness_max_lag_days` (2 days); otherwise `transportState = "FEED_STALE"`.
- `txcount` aggregates via `daily_sum`; `daa` aggregates strictly via arithmetic `daily_mean` (**7d Avg DAA** / **30d Avg DAA**, `notUniqueAddresses: true`) — never summed as weekly/monthly unique addresses.

## 4. Immutable `dist/` & Provenance Validator (`scripts/build_dist.py`, `scripts/validate_release.py`)
- Builds fresh `dist/` from an explicit 45-file allowlist and emits `dist/manifest.json` with per-file SHA-256 hashes and canonical `manifestHash`.
- Validates manifest integrity, zero extra unlisted files, field-level provenance across all JSON/Atom/HTML files, kill-switch completeness, DAA `daily_mean` compliance, CC BY 4.0 attribution, zero denied hosts, and zero third-party browser API calls.
