"""EarnErer V3.2 — Rights-enforced, zero-cost, cross-run quota-aware data pipeline.
- Bootstraps previous state from currently live published `manifest.json` + SHA-256-verified JSONs when `live_url` is provided.
- Enforces cross-run persistent daily API quota (max 1 normal growthepie refresh per UTC day): if today's verified live snapshot
  already refreshed growthepie today and `force_refresh` is False, reuses the verified live snapshot with 0 external calls.
- Never silently falls back to unverified repo seed data as `FEED_VERIFIED`; marks explicit `FEED_STALE`, `DEGRADED`, or `UNAVAILABLE`.
- Enforces persistent `sources/policy.json` killSwitch and per-source `enabled` flag; when disabled/revoked, strips the source's
  metrics, 90d series, derived windows, history observations, API v3 metrics, brief claims, and Atom feed items completely while
  preserving EarnErer's own original routes and project register.
"""
import copy
import datetime
import json
import os
import pathlib
import sys
import tempfile
from xml.sax.saxutils import escape as xml_escape

ROOT = pathlib.Path(__file__).resolve().parents[1]
if str(pathlib.Path(__file__).resolve().parent) not in sys.path:
    sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))

from adapters import growthepie, projects_register, routes as routes_adapter
from delta import SCHEMA_VERSION, compute_delta
from http_client import FetchError, fetch_live_verified_bundle, now_iso, parse_utc_iso
from policy import RightsDeniedError, check_ingest_allowed, load_policy

CANONICAL_URL = "https://dogukanerer.github.io/earnerer/"
REPO_URL = "https://github.com/dogukanerer/earnerer"


def _read_json(path):
    p = pathlib.Path(path)
    if not p.exists():
        return None
    try:
        return json.loads(p.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return None


def _write_json_atomic(path, obj):
    p = pathlib.Path(path)
    p.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=str(p.parent), suffix=".tmp")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(obj, f, indent=2, ensure_ascii=False)
            f.write("\n")
        os.replace(tmp, p)
    except Exception:
        if os.path.exists(tmp):
            os.unlink(tmp)
        raise


def _write_text_atomic(path, text):
    p = pathlib.Path(path)
    p.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=str(p.parent), suffix=".tmp")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write(text)
        os.replace(tmp, p)
    except Exception:
        if os.path.exists(tmp):
            os.unlink(tmp)
        raise


def _age_hours(iso_ts, now_utc):
    t1 = parse_utc_iso(iso_ts)
    t2 = parse_utc_iso(now_utc)
    if not t1 or not t2:
        return None
    d1 = datetime.datetime.fromisoformat(t1.replace("Z", "+00:00"))
    d2 = datetime.datetime.fromisoformat(t2.replace("Z", "+00:00"))
    return max(0.0, (d2 - d1).total_seconds() / 3600.0)


def _strip_network(policy, now_utc, rights_state, transport_state, reason, quota_decision="SKIPPED_RIGHTS"):
    entry = policy["_by_id"]["growthepie_base_chain"]
    return {
        "schemaVersion": SCHEMA_VERSION,
        "source_id": "growthepie_base_chain",
        "rightsState": rights_state,
        "transportState": transport_state,
        "quotaDecision": quota_decision,
        "freshnessOk": False,
        "chain": "base",
        "observedAt": None,
        "lastCheckedAt": now_utc,
        "reason": reason,
        "license": {
            "name": entry["license_version"],
            "uri": entry["license_uri"],
            "termsUrl": entry["evidence_url"],
            "dataLicenseDoc": "DATA_LICENSE.md",
            "thirdPartyDependencyNote": entry.get("third_party_dependency_note"),
            "attribution": entry["attribution_text"],
            "note": "Chain-wide transaction counts and daily active address averages measure Base L2 network activity only — NOT agent counts, job counts, weekly unique human users, or user income.",
        },
        "requestsUsed": 0,
        "metrics": {},
        "revisions": {},
    }


def _has_valid_metrics(net):
    if not isinstance(net, dict):
        return False
    m = net.get("metrics") or {}
    return bool(m.get("txcount") and m.get("daa"))


def _collect_network(
    policy,
    now_utc,
    prev_network,
    prev_from_live_verified=False,
    disable_feeds=False,
    offline=False,
    force_refresh=False,
    fetch=None,
):
    today_utc = now_utc[:10]
    entry = policy["_by_id"]["growthepie_base_chain"]
    allowed, rights_state, reason = check_ingest_allowed(
        policy, "growthepie_base_chain", today_utc=today_utc, disable_feeds=disable_feeds
    )
    if not allowed:
        return _strip_network(policy, now_utc, rights_state, "FEED_DISABLED_RIGHTS", reason, quota_decision="BLOCKED_KILL_SWITCH")

    max_stale = float(entry.get("max_stale_age_hours") or 72)

    # Cross-run persistent daily API quota & idempotency:
    # If today's SHA-256-verified live snapshot already refreshed growthepie on today_utc and is FEED_VERIFIED,
    # reuse it directly with 0 external calls (prevents push/retry/code-fix runs from exceeding 1 refresh/UTC day).
    if (
        prev_from_live_verified
        and not force_refresh
        and prev_network
        and prev_network.get("rightsState") == "LICENSED"
        and prev_network.get("transportState") == "FEED_VERIFIED"
        and _has_valid_metrics(prev_network)
        and str(prev_network.get("observedAt") or "")[:10] == today_utc
    ):
        reused = copy.deepcopy(prev_network)
        reused["schemaVersion"] = SCHEMA_VERSION
        reused["lastCheckedAt"] = now_utc
        reused["requestsUsed"] = 0
        reused["quotaDecision"] = "REUSED_VERIFIED_TODAY"
        return reused

    def _fallback(err_msg):
        if (
            prev_network
            and prev_network.get("rightsState") == "LICENSED"
            and _has_valid_metrics(prev_network)
        ):
            age = _age_hours(prev_network.get("observedAt"), now_utc)
            if age is not None and age <= max_stale:
                stale = copy.deepcopy(prev_network)
                stale["schemaVersion"] = SCHEMA_VERSION
                stale["rightsState"] = "LICENSED"
                # Never silently claim FEED_VERIFIED on fallback; distinguish live-verified stale vs unverified degraded!
                stale["transportState"] = "FEED_STALE" if prev_from_live_verified else "DEGRADED"
                stale["freshnessOk"] = False
                stale["lastCheckedAt"] = now_utc
                stale["requestsUsed"] = 0
                stale["staleAgeHours"] = round(age, 2)
                stale["staleReason"] = err_msg
                stale["quotaDecision"] = "FALLBACK_LIVE_STALE" if prev_from_live_verified else "FALLBACK_LOCAL_DEGRADED"
                return stale
        return _strip_network(policy, now_utc, "LICENSED", "UNAVAILABLE", err_msg, quota_decision="UNAVAILABLE")

    if offline:
        return _fallback("Offline build mode requested — external refresh skipped")

    try:
        res = growthepie.run(policy, now_utc, prev_network=prev_network, fetch=fetch)
        res["schemaVersion"] = SCHEMA_VERSION
        res["lastCheckedAt"] = now_utc
        res["quotaDecision"] = "REFRESHED_FORCE" if force_refresh else "REFRESHED_DAILY_QUOTA"
        return res
    except RightsDeniedError as e:
        return _strip_network(policy, now_utc, "DISABLED_RIGHTS", "FEED_DISABLED_RIGHTS", str(e), quota_decision="BLOCKED_RIGHTS")
    except (FetchError, ValueError, KeyError, TypeError) as e:
        return _fallback(str(e))


def _summarize_network(network):
    metrics_sum = {}
    for key, m in (network.get("metrics") or {}).items():
        metrics_sum[key] = {
            "metricId": m["metricId"],
            "metricName": m["metricName"],
            "unit": m["unit"],
            "aggregation": m.get("aggregation"),
            "notUniqueAddresses": bool(m.get("notUniqueAddresses")),
            "sourceUpdatedAt": m.get("sourceUpdatedAt"),
            "observedAt": m.get("observedAt"),
            "latestCompleteDay": m.get("latestCompleteDay"),
            "freshnessLagDays": m.get("freshnessLagDays"),
            "freshnessOk": m.get("freshnessOk"),
            "missingDaysIn90d": m.get("missingDaysIn90d"),
            "window7d": m.get("window7d"),
            "window30d": m.get("window30d"),
            "revisionsCount": len(m.get("revisionsDetected") or []),
            "sparkline30d": (m.get("daily90d") or [])[-30:],
        }
    return {
        "source_id": network.get("source_id"),
        "rightsState": network.get("rightsState"),
        "transportState": network.get("transportState"),
        "quotaDecision": network.get("quotaDecision"),
        "freshnessOk": network.get("freshnessOk"),
        "freshnessIssues": network.get("freshnessIssues") or [],
        "chain": network.get("chain"),
        "observedAt": network.get("observedAt"),
        "lastCheckedAt": network.get("lastCheckedAt"),
        "staleAgeHours": network.get("staleAgeHours"),
        "staleReason": network.get("staleReason"),
        "reason": network.get("reason"),
        "license": network.get("license"),
        "metrics": metrics_sum,
    }


def _build_status(policy, network, routes, projects, now_utc, live_bootstrap_status, disable_feeds=False):
    sources_status = []
    for s in policy["sources"]:
        sid = s["source_id"]
        if sid == "growthepie_base_chain":
            sources_status.append({
                "source_id": sid,
                "name": s["name"],
                "enabled": s["enabled"],
                "dataClass": s["data_class"],
                "rightsState": network["rightsState"],
                "transportState": network["transportState"],
                "quotaDecision": network.get("quotaDecision"),
                "licenseVersion": s["license_version"],
                "licenseUri": s["license_uri"],
                "evidenceUrl": s["evidence_url"],
                "reviewedDate": s["reviewed_date"],
                "nextReviewDate": s["next_human_review_date"],
                "lastCheckedAt": network.get("lastCheckedAt"),
                "lastSuccessAt": network.get("observedAt"),
                "requestsUsed": network.get("requestsUsed", 0),
                "attribution": (network.get("license") or {}).get("attribution") or s["attribution_text"],
                "note": network.get("staleReason") or network.get("reason") or (
                    "; ".join(network.get("freshnessIssues") or []) if network.get("freshnessIssues") else "Licensed Base chain txcount and daily mean DAA active."
                ),
            })
        elif sid == "curated_routes":
            sources_status.append({
                "source_id": sid,
                "name": s["name"],
                "enabled": s["enabled"],
                "dataClass": s["data_class"],
                "rightsState": "OWN_ORIGINAL",
                "transportState": "LOCAL_VALIDATED",
                "licenseVersion": s["license_version"],
                "licenseUri": s["license_uri"],
                "evidenceUrl": s["evidence_url"],
                "reviewedDate": s["reviewed_date"],
                "nextReviewDate": s["next_human_review_date"],
                "lastCheckedAt": now_utc,
                "lastSuccessAt": now_utc,
                "itemCount": len(routes),
                "attribution": s["attribution_text"],
                "note": "Original bilingual summaries with outbound links; not live third-party campaign scrapes.",
            })
        elif sid == "curated_projects":
            sources_status.append({
                "source_id": sid,
                "name": s["name"],
                "enabled": s["enabled"],
                "dataClass": s["data_class"],
                "rightsState": "OWN_ORIGINAL",
                "transportState": "LOCAL_VALIDATED",
                "licenseVersion": s["license_version"],
                "licenseUri": s["license_uri"],
                "evidenceUrl": s["evidence_url"],
                "reviewedDate": s["reviewed_date"],
                "nextReviewDate": s["next_human_review_date"],
                "lastCheckedAt": now_utc,
                "lastSuccessAt": now_utc,
                "itemCount": len(projects),
                "attribution": s["attribution_text"],
                "note": "Independent factual Base project register; zero DefiLlama metrics.",
            })
        else:
            sources_status.append({
                "source_id": sid,
                "name": s["name"],
                "enabled": s["enabled"],
                "dataClass": s["data_class"],
                "rightsState": s["decision"],
                "transportState": "NOT_INGESTED",
                "licenseVersion": s["license_version"],
                "licenseUri": s["license_uri"],
                "evidenceUrl": s["evidence_url"],
                "reviewedDate": s["reviewed_date"],
                "nextReviewDate": s["next_human_review_date"],
                "lastCheckedAt": now_utc,
                "lastSuccessAt": None,
                "attribution": s["attribution_text"],
                "note": s["attribution_text"],
            })
    return {
        "schemaVersion": SCHEMA_VERSION,
        "policyVersion": policy["policyVersion"],
        "defaultDecision": policy["defaultDecision"],
        "persistentKillSwitch": bool(policy.get("killSwitch")),
        "dispatchKillSwitch": bool(disable_feeds),
        "liveBootstrapStatus": live_bootstrap_status,
        "generatedAt": now_utc,
        "sources": sources_status,
    }


def _build_index(routes, projects, network, status):
    by_cat = {}
    by_model = {}
    active_routes = 0
    closed_routes = 0
    no_capital = 0
    beginner = 0
    for r in routes:
        if r.get("status") == "closed":
            closed_routes += 1
        else:
            active_routes += 1
            by_cat[r["category"]] = by_cat.get(r["category"], 0) + 1
            if r.get("rewardModel"):
                by_model[r["rewardModel"]] = by_model.get(r["rewardModel"], 0) + 1
            if r.get("capitalRequired") == 0:
                no_capital += 1
            if r.get("beginnerFriendly") is True:
                beginner += 1
    rights_counts = {}
    for s in status["sources"]:
        rs = s["rightsState"]
        rights_counts[rs] = rights_counts.get(rs, 0) + 1
    return {
        "activeCuratedRoutes": active_routes,
        "archivedCuratedRoutes": closed_routes,
        "noCapitalRoutes": no_capital,
        "beginnerRoutes": beginner,
        "curatedProjects": len(projects),
        "licensedNetworkMetrics": len((network.get("metrics") or {}).keys()),
        "networkRightsState": network.get("rightsState"),
        "networkTransportState": network.get("transportState"),
        "categories": by_cat,
        "rewardModels": by_model,
        "sourceRightsSummary": rights_counts,
        "scopeDisclaimer": "Counts reflect ONLY EarnErer's reviewed original route directory, independent project register, and licensed growthepie Base chain aggregates. Link-only external portals are never counted as live verified campaign totals.",
    }


def _build_brief(now_utc, network, routes, projects, delta):
    day = now_utc[:10]
    tx = (network.get("metrics") or {}).get("txcount")
    daa = (network.get("metrics") or {}).get("daa")
    en_lines = []
    tr_lines = []
    is_disabled = network.get("rightsState") != "LICENSED" or network.get("transportState") == "FEED_DISABLED_RIGHTS"

    if not is_disabled and network.get("transportState") in ("FEED_VERIFIED", "FEED_STALE", "DEGRADED") and tx and daa:
        tx_day = tx.get("latestCompleteDay") or {}
        daa_day = daa.get("latestCompleteDay") or {}
        tx7 = tx.get("window7d") or {}
        daa7 = daa.get("window7d") or {}
        tx_val = f"{tx_day['value']:,}" if tx_day.get("value") is not None else "n/a"
        daa_val = f"{daa_day['value']:,}" if daa_day.get("value") is not None else "n/a"
        daa_avg = f"{daa7['currentAvg']:,.1f}" if daa7.get("currentAvg") is not None else "n/a"
        tx_pct = f" ({tx7['pctChange']:+.2f}% vs prior 7d sum)" if tx7.get("pctChange") is not None else ""
        daa_pct = f" ({daa7['pctChange']:+.2f}% vs prior 7d daily mean)" if daa7.get("pctChange") is not None else ""
        tx_pct_tr = f" (önceki 7g toplama göre {tx7['pctChange']:+.2f}%)" if tx7.get("pctChange") is not None else ""
        daa_pct_tr = f" (önceki 7g günlük ortalamaya göre {daa7['pctChange']:+.2f}%)" if daa7.get("pctChange") is not None else ""
        state_tag = "" if network["transportState"] == "FEED_VERIFIED" else f" [{network['transportState']}]"
        en_lines.append(
            f"Base network activity ({tx_day.get('date', 'n/a')} UTC, complete day{state_tag}): {tx_val} daily transactions{tx_pct}; {daa_val} daily active addresses (7d Avg DAA: {daa_avg}{daa_pct}; daily mean, not weekly unique addresses). Source: growthepie (CC BY 4.0)."
        )
        tr_lines.append(
            f"Base ağ aktivitesi ({tx_day.get('date', 'n/a')} UTC, tam gün{state_tag}): {tx_val} günlük işlem{tx_pct_tr}; {daa_val} günlük aktif adres (7g Ort. DAA: {daa_avg}{daa_pct_tr}; günlük ortalama, haftalık benzersiz adres değildir). Kaynak: growthepie (CC BY 4.0)."
        )
    elif is_disabled:
        # Full kill-switch / revocation stripping: emit zero growthepie figures or claims
        en_lines.append(
            "External network metrics are currently disabled under EarnErer's source rights policy. Local planning tools, reviewed Base earning routes, and the independent project register remain fully available."
        )
        tr_lines.append(
            "Dış ağ metrikleri EarnErer kaynak hakları politikası kapsamında şu anda devre dışıdır. Yerel planlama araçları, incelenmiş Base kazanç yolları ve bağımsız proje kaydı eksiksiz kullanılabilir."
        )
    else:
        en_lines.append(
            f"Licensed Base network feed state: {network.get('transportState')}. Local planning tools and reviewed routes remain fully available."
        )
        tr_lines.append(
            f"Lisanslı Base ağ akışı durumu: {network.get('transportState')}. Yerel planlama araçları ve derlenmiş yollar eksiksiz kullanılabilir."
        )

    active_n = sum(1 for r in routes if r.get("status") != "closed")
    en_lines.append(
        f"Directory coverage: {active_n} reviewed original Base earning routes and {len(projects)} independent Base project entries. Verify active availability directly at each primary portal."
    )
    tr_lines.append(
        f"Dizin kapsamı: {active_n} incelenmiş özgün Base kazanç yolu ve {len(projects)} bağımsız Base proje kaydı. Güncel açıklığı her zaman birincil portaldan doğrulayın."
    )
    return {
        "schemaVersion": SCHEMA_VERSION,
        "date": day,
        "generatedAt": now_utc,
        "headline": f"EarnErer Base Dispatch — {day}",
        "headline_tr": f"EarnErer Base Bülteni — {day}",
        "summary": " ".join(en_lines),
        "summary_tr": " ".join(tr_lines),
        "points": en_lines,
        "points_tr": tr_lines,
        "networkRightsState": network.get("rightsState"),
        "networkState": network.get("transportState"),
        "attribution": None if is_disabled else (network.get("license") or {}).get("attribution"),
        "deltaCounts": delta.get("counts"),
    }


def _update_history(prev_history, now_utc, network, routes, projects):
    is_disabled = network.get("rightsState") != "LICENSED" or network.get("transportState") == "FEED_DISABLED_RIGHTS"
    raw_entries = list((prev_history or {}).get("entries") or [])
    entries = []
    for e in raw_entries:
        if e.get("schemaVersion") != SCHEMA_VERSION:
            continue
        cleaned = dict(e)
        if is_disabled:
            # Full-scope kill-switch/revocation: strip growthepie historical values from history.json too!
            cleaned["txcountDate"] = None
            cleaned["txcount"] = None
            cleaned["daaDate"] = None
            cleaned["daa"] = None
            cleaned["networkRightsState"] = "DISABLED_RIGHTS"
            cleaned["networkTransportState"] = "FEED_DISABLED_RIGHTS"
        entries.append(cleaned)

    tx = None if is_disabled else ((network.get("metrics") or {}).get("txcount") or {}).get("latestCompleteDay")
    daa = None if is_disabled else ((network.get("metrics") or {}).get("daa") or {}).get("latestCompleteDay")
    day = now_utc[:10]
    row = {
        "schemaVersion": SCHEMA_VERSION,
        "date": day,
        "observedAt": now_utc,
        "networkRightsState": network.get("rightsState"),
        "networkTransportState": network.get("transportState"),
        "txcountDate": tx["date"] if tx else None,
        "txcount": tx["value"] if tx else None,
        "daaDate": daa["date"] if daa else None,
        "daa": daa["value"] if daa else None,
        "curatedRoutes": sum(1 for r in routes if r.get("status") != "closed"),
        "curatedProjects": len(projects),
    }
    if entries and entries[-1].get("date") == day:
        entries[-1] = row
    else:
        entries.append(row)
    entries = entries[-90:]
    return {
        "schemaVersion": SCHEMA_VERSION,
        "updatedAt": now_utc,
        "retentionDays": 90,
        "entries": entries,
    }


def _render_atom(brief, network, now_utc):
    day = brief["date"]
    is_disabled = network.get("rightsState") != "LICENSED" or network.get("transportState") == "FEED_DISABLED_RIGHTS"
    title = xml_escape("EarnErer — Base Ecosystem Dispatch")
    subtitle = xml_escape(
        "Independent Base opportunity desk and local planning tools."
        if is_disabled
        else "Independent Base opportunity desk, local planning tools, and licensed CC BY 4.0 Base network metrics."
    )
    entry_title = xml_escape(brief["headline"])
    entry_summary = xml_escape(brief["summary"])
    rights = xml_escape(
        "Original editorial content: MIT (EarnErer)."
        if is_disabled
        else "Code and original editorial content: MIT (EarnErer). Base chain txcount and daily mean DAA: Source: growthepie (https://www.growthepie.com), CC BY 4.0."
    )
    feed_id = xml_escape("tag:dogukanerer.github.io,2026:earnerer:base:atom")
    entry_id = xml_escape(f"tag:dogukanerer.github.io,2026:earnerer:base:brief:{day}")
    return f"""<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <id>{feed_id}</id>
  <title>{title}</title>
  <subtitle>{subtitle}</subtitle>
  <updated>{xml_escape(now_utc)}</updated>
  <link href="{xml_escape(CANONICAL_URL)}" rel="alternate" type="text/html"/>
  <link href="{xml_escape(CANONICAL_URL + 'atom.xml')}" rel="self" type="application/atom+xml"/>
  <author>
    <name>EarnErer</name>
    <uri>{xml_escape(REPO_URL)}</uri>
  </author>
  <rights>{rights}</rights>
  <entry>
    <id>{entry_id}</id>
    <title>{entry_title}</title>
    <updated>{xml_escape(now_utc)}</updated>
    <link href="{xml_escape(CANONICAL_URL + '#today')}" rel="alternate" type="text/html"/>
    <summary type="text">{entry_summary}</summary>
  </entry>
</feed>
"""


def _api_meta(now_utc, source_date, sources_used):
    return {
        "schemaVersion": SCHEMA_VERSION,
        "product": "EarnErer",
        "edition": "Base",
        "generatedAt": now_utc,
        "sourceDataDate": source_date,
        "canonicalBaseUrl": CANONICAL_URL,
        "repository": REPO_URL,
        "codeLicense": {"name": "MIT", "uri": "https://opensource.org/licenses/MIT", "file": "LICENSE"},
        "dataLicenseDoc": "DATA_LICENSE.md",
        "noticeFile": "NOTICE",
        "independenceNotice": "EarnErer is an independent software product. Not affiliated with or endorsed by Base or Coinbase.",
        "sources": sources_used,
    }


def run_pipeline(
    root=ROOT,
    output_dir=None,
    now_utc=None,
    disable_feeds=False,
    offline=False,
    force_refresh=False,
    live_url=None,
    live_loader=None,
    fetch=None,
    policy_path=None,
):
    root = pathlib.Path(root)
    out = pathlib.Path(output_dir) if output_dir else root
    now_utc = now_utc or now_iso()
    policy = load_policy(policy_path or (root / "sources" / "policy.json"))

    # Step 1: Bootstrap previous state from SHA-256-verified live deployment if live_url/live_loader provided
    prev_earnerer = None
    prev_network = None
    prev_history = None
    prev_from_live_verified = False
    live_bootstrap_status = "LOCAL_ONLY"

    if live_loader or live_url:
        bundle = live_loader(live_url) if live_loader else fetch_live_verified_bundle(live_url)
        if bundle and bundle.get("verified"):
            prev_earnerer = bundle.get("earnerer")
            prev_network = bundle.get("network")
            prev_history = bundle.get("history")
            prev_from_live_verified = True
            live_bootstrap_status = "LIVE_VERIFIED"
        else:
            live_bootstrap_status = f"LIVE_UNAVAILABLE ({(bundle or {}).get('reason', 'unknown')})"

    # Only fall back to output_dir (e.g. local repeat run) if live bootstrap was not requested; never silently treat repo seed as live!
    if not prev_from_live_verified and not (live_url or live_loader):
        prev_earnerer = _read_json(out / "data" / "earnerer.json")
        prev_network = _read_json(out / "data" / "network.json")
        prev_history = _read_json(out / "data" / "history.json")

    routes = routes_adapter.load(root / "data" / "routes.json")
    projects = projects_register.load(root / "data" / "projects_register.json")
    network = _collect_network(
        policy,
        now_utc,
        prev_network=prev_network,
        prev_from_live_verified=prev_from_live_verified,
        disable_feeds=disable_feeds,
        offline=offline,
        force_refresh=force_refresh,
        fetch=fetch,
    )

    delta = compute_delta(prev_earnerer, routes, network, now_utc)
    status = _build_status(policy, network, routes, projects, now_utc, live_bootstrap_status, disable_feeds=disable_feeds)
    index = _build_index(routes, projects, network, status)
    brief = _build_brief(now_utc, network, routes, projects, delta)
    history = _update_history(prev_history, now_utc, network, routes, projects)
    network_summary = _summarize_network(network)

    tx_date = (((network.get("metrics") or {}).get("txcount") or {}).get("latestCompleteDay") or {}).get("date")
    source_date = tx_date or now_utc[:10]
    is_net_disabled = network.get("rightsState") != "LICENSED" or network.get("transportState") == "FEED_DISABLED_RIGHTS"

    earnerer_payload = {
        "schemaVersion": SCHEMA_VERSION,
        "brand": "EarnErer",
        "edition": "Base",
        "generatedAt": now_utc,
        "sourceDataDate": source_date,
        "liveBootstrapStatus": live_bootstrap_status,
        "independenceNotice": "EarnErer is an independent software product. It is not affiliated with, endorsed by, or sponsored by Base, Coinbase, Virtuals, Kaito, or any listed project.",
        "routes": routes,
        "networkSummary": network_summary,
        "delta": delta,
        "index": index,
        "brief": brief,
        "policySummary": {
            "policyVersion": policy["policyVersion"],
            "defaultDecision": policy["defaultDecision"],
            "persistentKillSwitch": bool(policy.get("killSwitch")),
            "dispatchKillSwitch": bool(disable_feeds),
        },
        "attribution": {
            "code": "MIT License (EarnErer, see LICENSE).",
            "editorial": "Original editorial summaries and project register by EarnErer (MIT).",
            "network": None if is_net_disabled else ((network.get("license") or {}).get("attribution") if network.get("metrics") else None),
            "dataLicenseDoc": "DATA_LICENSE.md",
        },
    }

    projects_payload = {
        "schemaVersion": SCHEMA_VERSION,
        "generatedAt": now_utc,
        "rightsState": "OWN_ORIGINAL",
        "license": "MIT",
        "note": "Independent factual Base project register authored by EarnErer. Contains zero third-party TVL, fee, or ranking exports.",
        "projects": projects,
    }

    _write_json_atomic(out / "data" / "earnerer.json", earnerer_payload)
    _write_json_atomic(out / "data" / "network.json", network)
    _write_json_atomic(out / "data" / "projects.json", projects_payload)
    _write_json_atomic(out / "data" / "status.json", status)
    _write_json_atomic(out / "data" / "history.json", history)
    _write_json_atomic(out / "data" / "brief.json", brief)
    _write_text_atomic(out / "atom.xml", _render_atom(brief, network, now_utc))

    # Versioned open JSON API v3 (per-source license metadata & attribution; zero restricted third-party data)
    api_dir = out / "api" / "v3"
    mit_src = {"source_id": "curated_routes", "rightsState": "OWN_ORIGINAL", "license": "MIT", "licenseUri": "https://opensource.org/licenses/MIT"}
    proj_src = {"source_id": "curated_projects", "rightsState": "OWN_ORIGINAL", "license": "MIT", "licenseUri": "https://opensource.org/licenses/MIT"}
    gtp_src = {
        "source_id": "growthepie_base_chain",
        "rightsState": network["rightsState"],
        "transportState": network["transportState"],
        "license": "CC BY 4.0",
        "licenseUri": "https://creativecommons.org/licenses/by/4.0/",
        "termsUrl": "https://www.growthepie.com/data-terms",
        "attribution": None if is_net_disabled else (network.get("license") or {}).get("attribution"),
        "daaSemanticsNote": "7d/30d DAA windows report arithmetic daily averages (daily_mean), NOT weekly or monthly unique addresses.",
    }

    active_meta_sources = [mit_src, proj_src] if is_net_disabled else [gtp_src, mit_src, proj_src]

    _write_json_atomic(api_dir / "index.json", {
        "meta": _api_meta(now_utc, source_date, active_meta_sources),
        "endpoints": {
            "routes": "./routes.json",
            "network": "./network.json",
            "projects": "./projects.json",
            "status": "./status.json",
            "brief": "./brief.json",
            "atomFeed": "../../atom.xml",
            "manifest": "../../manifest.json",
        },
        "index": index,
    })
    _write_json_atomic(api_dir / "routes.json", {
        "meta": _api_meta(now_utc, now_utc[:10], [mit_src]),
        "routes": routes,
    })
    _write_json_atomic(api_dir / "network.json", {
        "meta": _api_meta(now_utc, source_date, [gtp_src]),
        "network": network,
    })
    _write_json_atomic(api_dir / "projects.json", {
        "meta": _api_meta(now_utc, now_utc[:10], [proj_src]),
        "projects": projects,
    })
    _write_json_atomic(api_dir / "status.json", {
        "meta": _api_meta(now_utc, source_date, [gtp_src, mit_src, proj_src]),
        "status": status,
    })
    _write_json_atomic(api_dir / "brief.json", {
        "meta": _api_meta(now_utc, source_date, [mit_src] if is_net_disabled else [gtp_src, mit_src]),
        "brief": brief,
    })

    return {
        "generatedAt": now_utc,
        "liveBootstrapStatus": live_bootstrap_status,
        "networkRightsState": network["rightsState"],
        "networkTransportState": network["transportState"],
        "quotaDecision": network.get("quotaDecision"),
        "routesCount": len(routes),
        "projectsCount": len(projects),
        "requestsUsed": network.get("requestsUsed", 0),
    }
