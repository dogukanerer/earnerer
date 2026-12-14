"""Honest delta computation for EarnErer V3.2.
Compares ONLY permitted complete observations:
- Editorial changes in EarnErer's own curated routes (OWN_ORIGINAL).
- Complete UTC day advances and historical upstream revisions in licensed growthepie Base metrics.
Never marks a rights-disabled, link-only, or outage-missing upstream as 'closed'.
"""

SCHEMA_VERSION = "3.2.0"


def _route_sig(r):
    return (
        r.get("title"),
        r.get("status"),
        r.get("rewardLabel"),
        r.get("requirements"),
        r.get("url"),
        r.get("reviewedAt"),
    )


def compute_delta(prev_earnerer, cur_routes, cur_network, now_utc):
    prev_schema = (prev_earnerer or {}).get("schemaVersion")
    is_baseline = not prev_earnerer or prev_schema != SCHEMA_VERSION
    prev_at = (prev_earnerer or {}).get("generatedAt")

    added, removed, changed = [], [], []
    if not is_baseline:
        prev_routes = {r["id"]: r for r in (prev_earnerer.get("routes") or []) if r.get("id")}
        cur_map = {r["id"]: r for r in cur_routes if r.get("id")}
        for rid, r in cur_map.items():
            if rid not in prev_routes:
                added.append({"id": rid, "title": r["title"], "title_tr": r["title_tr"], "category": r["category"]})
            elif _route_sig(r) != _route_sig(prev_routes[rid]):
                changed.append({"id": rid, "title": r["title"], "title_tr": r["title_tr"], "reviewedAt": r["reviewedAt"]})
        for rid, r in prev_routes.items():
            if rid not in cur_map:
                removed.append({"id": rid, "title": r["title"], "title_tr": r.get("title_tr", r["title"])})

    net_changes = []
    revisions = []
    if cur_network and cur_network.get("transportState") in ("FEED_VERIFIED", "FEED_STALE", "DEGRADED"):
        prev_net_summary = (prev_earnerer or {}).get("networkSummary") or {}
        prev_metrics = prev_net_summary.get("metrics") or {}
        for key, m in (cur_network.get("metrics") or {}).items():
            latest = m.get("latestCompleteDay")
            prev_latest = (prev_metrics.get(key) or {}).get("latestCompleteDay")
            if latest and (not prev_latest or prev_latest.get("date") != latest.get("date")):
                net_changes.append({
                    "metricId": key,
                    "metricName": m.get("metricName"),
                    "date": latest["date"],
                    "value": latest["value"],
                    "previousDate": prev_latest["date"] if prev_latest else None,
                    "previousValue": prev_latest["value"] if prev_latest else None,
                })
            for rev in (m.get("revisionsDetected") or []):
                revisions.append({"metricId": key, **rev})

    return {
        "schemaVersion": SCHEMA_VERSION,
        "computedAt": now_utc,
        "previousAt": prev_at,
        "isBaseline": is_baseline,
        "discontinuityNote": (
            "Initial EarnErer V3.2 baseline — subsequent runs compare against the SHA-256-verified live snapshot."
            if is_baseline
            else None
        ),
        "routesAdded": added,
        "routesChanged": changed,
        "routesRemoved": removed,
        "networkAdvances": net_changes,
        "networkRevisions": revisions,
        "counts": {
            "routesAdded": len(added),
            "routesChanged": len(changed),
            "routesRemoved": len(removed),
            "networkAdvances": len(net_changes),
            "networkRevisions": len(revisions),
        },
        "note": "Only permitted licensed observations and EarnErer's own editorial edits are compared. Link-only or rights-disabled platforms are never reported as closed.",
    }
