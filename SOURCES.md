# Sources & Rights Registry — EarnErer V3.2

Machine-enforced default-deny policy lives in [`sources/policy.json`](./sources/policy.json) (`defaultDecision: "DENY"`, persistent `"killSwitch"`, per-source `"enabled"` flag, granular permission booleans, and `allowed_metrics`) and is enforced by [`scripts/policy.py`](./scripts/policy.py) and [`scripts/validate_release.py`](./scripts/validate_release.py).

## Verified Source Decisions (Reviewed 2026-12-14)

| Source ID | Source | Enabled | Rights State | Allowed Fields / Metrics | License / Evidence | Attribution & Scope |
|---|---|---|---|---|---|---|
| `growthepie_base_chain` | growthepie | `true` | `LICENSED` | Base `txcount` & `daa` only (90 complete UTC days; 7d/30d txcount sum & 7d/30d daily-mean DAA) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) · [Data Terms (Jun 2, 2026)](https://www.growthepie.com/data-terms) | Chain-level RPC/indexer aggregates with **zero DefiLlama dependency**. Full transformations documented in [DATA_LICENSE.md](./DATA_LICENSE.md). |
| `curated_routes` | EarnErer Original Routes | `true` | `OWN_ORIGINAL` | 25 original EN/TR route entries (`data/routes.json`) | MIT | Original summaries with outbound links; never scraped third-party listings. |
| `curated_projects` | EarnErer Project Register | `true` | `OWN_ORIGINAL` | 18 independent factual Base projects (`data/projects_register.json`) | MIT | Official URLs, docs, repos, contribution pathways; zero DefiLlama metrics. |
| `defillama` | DefiLlama | `false` | `DISABLED_RIGHTS` | None | [Terms §§7–8](https://defillama.com/terms) | Personal non-commercial / republishing restrictions. Blocked in code & validator. |
| `coinbase_x402_discovery` | Coinbase CDP x402 Discovery | `false` | `DISABLED_RIGHTS` | None | [CDP ToS §9](https://www.coinbase.com/legal/developer-platform/terms-of-service) | Restricts collection, caching, and third-party sharing without written permission. |
| `immunefi` | Immunefi | `false` | `LINK_ONLY` | Outbound link only | [Terms §7](https://immunefi.com/terms-of-use/) | Automated ingestion disabled. |
| `cantina` | Cantina | `false` | `LINK_ONLY` | Outbound link only | [cantina.xyz](https://cantina.xyz/) | Redistribution rights not established. |
| `sherlock` | Sherlock | `false` | `LINK_ONLY` | Outbound link only | [audits.sherlock.xyz](https://audits.sherlock.xyz/contests) | Redistribution rights not established. |
| `virtuals_acp` | Virtuals ACP | `false` | `LINK_ONLY` | Outbound link only | [Virtual-Protocol/acp-cli](https://github.com/Virtual-Protocol/acp-cli) | Catalog/revenue redistribution rights not established. |
| `bountycaster` | Bountycaster | `false` | `LINK_ONLY` | Outbound link only | [bountycaster.xyz](https://www.bountycaster.xyz/) | User-content redistribution rights not established. |
| `basebounty` | BaseBounty | `false` | `LINK_ONLY` | Outbound link only | [basebounty.app/developers](https://www.basebounty.app/developers) | Pending explicit written permission (draft request below). |

## Draft Written Permission Request — BaseBounty

> Subject: Request for written data redistribution permission — EarnErer (independent Base ecosystem directory)
>
> Hello BaseBounty team,
>
> I maintain **EarnErer** (https://github.com/dogukanerer/earnerer), a free, static, open-source Base ecosystem opportunity desk. Currently, EarnErer links to BaseBounty as `LINK_ONLY` and does not ingest or cache your public API responses.
>
> We would like to request explicit written permission (or a published data license) to fetch structured metadata (`GET /api/v1/bounties`, at most once per UTC day, `User-Agent: EarnErer/3.2`) and publish bounty ID, title, status, reward amount/asset, deadline, and canonical link back to `basebounty.app` with attribution.
>
> Please let us know if you permit this use and any required attribution, rate limit, or field restrictions.
>
> Thank you,
> Dogukan Erer
