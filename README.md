# EarnErer — Base Edition (V3.2)

**Independent opportunity desk for the Base ecosystem.**

- **Live site:** https://dogukanerer.github.io/earnerer/
- **Repository:** https://github.com/dogukanerer/earnerer
- **Operating cost:** \$0 USD (static HTML/CSS/JS on GitHub Pages + Python stdlib pipeline in GitHub Actions)
- **Languages:** English (default) & Turkish (`TR`)
- **Independence:** EarnErer is an independent software product. It is not affiliated with, endorsed by, or sponsored by Base, Coinbase, growthepie, Virtuals, Kaito, or any listed project. "Base" is used strictly to describe the supported ecosystem.

## Core Modules (9 Modules)

1. **Today** — Licensed Base chain activity (`txcount` & daily-mean `daa` via `growthepie`, CC BY 4.0) with explicit caveat that 7d/30d Avg DAA is an arithmetic daily average (NOT weekly/monthly unique addresses), bilingual Daily Dispatch Brief, Atom feed (`atom.xml`), API v3, reviewed routes, personal deadlines, and Source Rights & Health rail.
2. **Explore** — Searchable, filterable directory of 25 reviewed original Base routes (24 active + 1 archived) merged with locally stored **Private Opportunities**.
3. **Match** — Transparent deterministic criteria matching (requires ≥2 evaluable criteria; zero demographic profiling; never a probability of winning).
4. **Delta** — Complete UTC observations, upstream historical revisions, and EarnErer's own editorial directory diffs compared against SHA-256-verified live snapshots.
5. **Agents** — **Agent Profit Lab**, **Manual AgentCompare** (unit + asset grouped min/median/max), educational **x402 Protocol Sandbox** (zero external endpoint probing), and **Base Network & Official Portals**.
6. **Creators** — Original bilingual overview of Kaito Studio (`Katalyst`, `Select`, `Partner`; legacy Yaps sunset noted) and Base creator routes.
7. **Projects** — EarnErer's independently authored factual Base project register (18 projects, official links, docs, repos, contribution routes, Base evidence; zero DefiLlama TVL/fees/rankings).
8. **Index** — Honest directory coverage counts, **9-Model Reward Math** (refundable vs forfeitable bond, fees counted once, `hours=0` safe, explicit `USDC`/`USD`/`ETH` units), **Sources & Rights Registry**, and **Privacy & Methodology**.
9. **Workspace** — Zero-wallet local shortlist, status, notes, deadlines, `.ics` calendar export, JSON backup/import (prototype-pollution safe; blocks restricted third-party catalogs), formula-neutralized CSV export, time/payout log, and filter presets.

## Local Build & Verification

```bash
npm ci
python3 scripts/update.py --offline --output-dir _stage
python3 scripts/build_dist.py --data-root _stage --dist-dir dist
python3 scripts/validate_release.py --dist-dir dist
npm run test:py
npm run test:js
npm run test:e2e
```

## Licensing & Attribution

- **Source code & original editorial content:** [MIT License](./LICENSE)
- **Third-party data & transformations (CC BY 4.0):** [DATA_LICENSE.md](./DATA_LICENSE.md) and [NOTICE](./NOTICE)
  - Base chain `txcount` and `daa`: **Source: [growthepie](https://www.growthepie.com), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)** (chain-level RPC/indexer aggregates; zero DefiLlama dependency).
- **Fonts (SIL OFL 1.1):** [IBM Plex OFL](./assets/fonts/OFL-IBM-Plex.txt) and [Instrument Serif OFL](./assets/fonts/OFL-Instrument-Serif.txt).
