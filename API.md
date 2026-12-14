# Open JSON API v3, Atom Feed & Manifest — EarnErer V3.2

Base URL: `https://dogukanerer.github.io/earnerer/`

## Endpoints

| Path | Content | License & Attribution |
|---|---|---|
| `/manifest.json` | Immutable release SHA-256 manifest for every published file | MIT |
| `/atom.xml` | RFC 4287 Atom 1.0 daily dispatch feed | MIT + CC BY 4.0 attribution (when network feed active) |
| `/api/v3/index.json` | Endpoint directory & honest coverage counts | Code: MIT · Data: see `DATA_LICENSE.md` |
| `/api/v3/routes.json` | 25 reviewed original Base routes (`OWN_ORIGINAL`) | MIT |
| `/api/v3/network.json` | 90-day complete UTC Base `txcount` (7d/30d sum) & `daa` (7d/30d **daily mean Avg DAA**, NOT unique addresses) | **CC BY 4.0** — Source: [growthepie](https://www.growthepie.com) |
| `/api/v3/projects.json` | 18 independent factual Base projects (`OWN_ORIGINAL`) | MIT |
| `/api/v3/status.json` | Machine-enforced rights & transport status per source | MIT |
| `/api/v3/brief.json` | Bilingual EN/TR daily dispatch brief | MIT + CC BY 4.0 attribution |

Every `/api/v3/*.json` document includes a `meta` block separating `codeLicense` (MIT), `dataLicenseDoc` (`DATA_LICENSE.md`), `noticeFile` (`NOTICE`), `independenceNotice`, and per-source `sources` license metadata.
