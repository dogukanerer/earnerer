# Data & Third-Party Content License — EarnErer

EarnErer strictly separates **source code licensing** from **third-party data and font licensing**.

## 1. Source Code & Original Editorial Content (MIT)

- All EarnErer software code (`src/`, `scripts/`, `tests/`, `.github/workflows/`) and EarnErer's own independently authored bilingual route summaries (`data/routes.json`) and factual Base project register (`data/projects_register.json`) are licensed under the **[MIT License](./LICENSE)**, Copyright (c) 2026 Dogukan Erer.

## 2. Licensed Third-Party Chain Activity Data (CC BY 4.0)

- **Provider:** [growthepie](https://www.growthepie.com)
- **License:** [Creative Commons Attribution 4.0 International (CC BY 4.0)](https://creativecommons.org/licenses/by/4.0/)
- **Terms Reference:** [growthepie Data Terms](https://www.growthepie.com/data-terms) (reviewed 2026-12-14; terms updated June 2, 2026)
- **Scope & Fields Used:** Base chain-level complete UTC daily `txcount` (Transaction Count) and `daa` (Daily Active Addresses) only (`https://api.growthepie.com/v1/metrics/chains/base/txcount.json` and `daa.json`). Neither metric relies on DefiLlama or excluded third-party datasets.
- **Transformations Performed by EarnErer:**
  1. Excluded incomplete current UTC day and future timestamps; preserved missing historical days explicitly as `null` without interpolation.
  2. Retained a rolling 90-day complete UTC calendar window.
  3. Computed comparable full-window 7-day and 30-day totals for `txcount` (`daily_sum`) and **7-day / 30-day arithmetic daily averages** for `daa` (`daily_mean`, explicitly noting that daily active address averages are NOT weekly or monthly unique addresses).
  4. Tracked upstream historical revisions separately from new daily advances.
- **Required Attribution:** `Source: growthepie (https://www.growthepie.com), CC BY 4.0; transformed by EarnErer (90d complete UTC window, 7d/30d txcount sums and 7d/30d daily mean DAA).`
- **No Endorsement:** Use of CC BY 4.0 data does not imply affiliation with or endorsement by growthepie, Base, or Coinbase.

## 3. Disabled & Link-Only Third-Party Sources

- EarnErer does **not** ingest, cache, or redistribute third-party catalogs from DefiLlama (`DISABLED_RIGHTS`), Coinbase CDP x402 Discovery (`DISABLED_RIGHTS`), Immunefi (`LINK_ONLY`), Cantina (`LINK_ONLY`), Sherlock (`LINK_ONLY`), Virtuals ACP (`LINK_ONLY`), Bountycaster (`LINK_ONLY`), or BaseBounty (`LINK_ONLY`).

## 4. Self-Hosted Fonts (SIL Open Font License 1.1)

- **IBM Plex Sans & IBM Plex Mono:** [`assets/fonts/OFL-IBM-Plex.txt`](./assets/fonts/OFL-IBM-Plex.txt)
- **Instrument Serif:** [`assets/fonts/OFL-Instrument-Serif.txt`](./assets/fonts/OFL-Instrument-Serif.txt)
