# Deployment, Operations & Kill-Switch Runbook — EarnErer V3.2

- **Repository:** https://github.com/dogukanerer/earnerer
- **Live URL:** https://dogukanerer.github.io/earnerer/
- **Cost:** \$0 USD (GitHub Pages + GitHub Actions free tier).

## Pinned GitHub Actions Workflows (Full 40-Char Commit SHAs)
- `actions/checkout@11d5960a326750d5838078e36cf38b85af677262`
- `actions/setup-python@a26af69be951a213d495a4c3e4e4022e16d87065`
- `actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020`
- `actions/configure-pages@983d7736d9b0ae728b81ab479565c72886d7745b`
- `actions/upload-pages-artifact@56afc609e74202658d3ffba0e8f6dda462b719fa`
- `actions/deploy-pages@d6db90164ac5ed86f2b6aed7e0febac5b3c0c03e`

## Daily Quota & Continuity Behavior
- `build-verify-deploy.yml` runs on `push` to `main`, daily `schedule` (`30 6 * * *` UTC), and `workflow_dispatch`.
- Each run bootstraps from live `https://dogukanerer.github.io/earnerer/manifest.json` (SHA-256 verified). If today's live snapshot already contains verified `growthepie` data for the current UTC day, repeated pushes/retries reuse it with **0 external API calls** (`REUSED_VERIFIED_TODAY`).
- Zero automated bot commits are made to `main`; the exact verified `dist/` artifact is uploaded and deployed.

## Kill-Switch & Rollback
- **Persistent Kill Switch (Recommended):** Set `"killSwitch": true` (or `"enabled": false` on a source) in `sources/policy.json` and push to `main`. All outputs for that source (current metrics, 90d series, history, API v3, brief, `atom.xml`) are stripped persistently across all future deployments.
- **Emergency Single-Run Kill Switch:** Trigger `workflow_dispatch` with `disable_feeds=true`.
- **Shared-Origin Caveat:** `dogukanerer.github.io` is a shared GitHub Pages user origin; all static pages under `dogukanerer.github.io/*` share browser `localStorage`. Static GitHub Pages cannot configure custom HTTP response headers like `frame-ancestors`.
