# Research Log — EarnErer V3.2 (2026-12-14)

## 1. Licensed Open-Data Audit

- **growthepie (`https://www.growthepie.com/data-terms`, reviewed 2026-12-14; terms updated June 2, 2026):**
  - Public API and site data explicitly licensed under **CC BY 4.0** (`https://creativecommons.org/licenses/by/4.0/`) for sharing, adaptation, dashboards, and commercial/non-commercial applications with attribution and no implied endorsement.
  - Endpoints used: Base `txcount` (`https://api.growthepie.com/v1/metrics/chains/base/txcount.json`) and Base `daa` (`https://api.growthepie.com/v1/metrics/chains/base/daa.json`) ONLY.
  - Neither `txcount` nor `daa` relies on DefiLlama or excluded third-party datasets; both are growthepie's own chain-level RPC/indexer aggregates.
  - Fair-use rate limits enforced: sequential requests, `<= 8 req/min` sliding window, max 6 req/run, and cross-run daily idempotency (`<= 1` normal refresh per UTC day via SHA-256 live manifest bootstrap).
  - **Metric accuracy:** `daa` 7d and 30d comparisons are reported strictly as **arithmetic daily means (`7d Avg DAA` / `30d Avg DAA`)**, explicitly stating they are NOT weekly or monthly unique addresses.

## 2. Brand Preliminary Screen (`BRAND_REVIEW_PENDING`)

- Preliminary web and GitHub search for `"EarnErer"` on 2026-12-14 found no existing software products or repositories (`dogukanerer/earnerer` available, HTTP 404).
- Formal trademark registry clearance (TURKPATENT, WIPO, EUIPO TMview, USPTO) is NOT performed by automated tools and remains pending owner legal review (`BRAND_REVIEW_PENDING`).
