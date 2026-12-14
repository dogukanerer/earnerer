"""Machine-enforced source rights, persistent kill-switch, and egress policy registry (default DENY)."""
import json
import pathlib
import urllib.parse

ROOT = pathlib.Path(__file__).resolve().parents[1]
POLICY_PATH = ROOT / "sources" / "policy.json"

ALLOWED_DECISIONS = {"LICENSED", "OWN_ORIGINAL", "LINK_ONLY", "DISABLED_RIGHTS", "NOT_CONFIGURED"}
REQUIRED_PERMS = ("ingest", "store", "transform", "publish", "export")


class RightsDeniedError(PermissionError):
    pass


def load_policy(path=POLICY_PATH):
    data = json.loads(pathlib.Path(path).read_text(encoding="utf-8"))
    if data.get("defaultDecision") != "DENY" or not isinstance(data.get("sources"), list):
        raise ValueError("Invalid sources/policy.json: defaultDecision must be DENY")
    if not isinstance(data.get("killSwitch"), bool):
        raise ValueError("Invalid sources/policy.json: persistent killSwitch boolean is required")
    by_id = {}
    for s in data["sources"]:
        sid = s.get("source_id")
        dec = s.get("decision")
        if not sid or dec not in ALLOWED_DECISIONS:
            raise ValueError(f"Invalid source policy entry: {sid!r} -> {dec!r}")
        if not isinstance(s.get("enabled"), bool):
            raise ValueError(f"Source {sid!r} missing boolean 'enabled' field")
        if not isinstance(s.get("redistribution_permitted"), bool):
            raise ValueError(f"Source {sid!r} missing boolean 'redistribution_permitted' field")
        if not isinstance(s.get("attribution_required"), bool):
            raise ValueError(f"Source {sid!r} missing boolean 'attribution_required' field")
        by_id[sid] = s
    data["_by_id"] = by_id
    return data


def is_review_expired(entry, today_utc):
    nxt = entry.get("next_human_review_date")
    return not nxt or str(today_utc)[:10] > str(nxt)[:10]


def check_ingest_allowed(
    policy,
    source_id,
    url=None,
    metric_id=None,
    today_utc="2026-12-14",
    disable_feeds=False,
):
    """Return (allowed: bool, rights_state: str, reason: str).
    Enforces default-deny, persistent repo killSwitch, per-source enabled flag,
    all permission booleans, redistribution flag, attribution requirements,
    review expiry, allowed_metrics, HTTPS scheme, allowed_hosts, and exact allowed_endpoints.
    """
    entry = policy.get("_by_id", {}).get(source_id)
    if not entry:
        return False, "DISABLED_RIGHTS", "Unknown source (default deny)"

    dec = entry["decision"]

    # 1. Persistent repository kill switch or manual dispatch kill switch for external feeds
    if dec == "LICENSED" and (policy.get("killSwitch") is True or disable_feeds):
        src = "persistent policy.json killSwitch" if policy.get("killSwitch") else "dispatch kill-switch"
        return False, "DISABLED_RIGHTS", f"External licensed feeds disabled via {src}"

    # 2. Per-source persistent enabled flag
    if entry.get("enabled") is not True:
        return False, ("DISABLED_RIGHTS" if dec == "LICENSED" else dec), f"Source persistently disabled (enabled=false)"

    # 3. Decision allowlist
    if dec not in ("LICENSED", "OWN_ORIGINAL"):
        return False, dec, entry.get("attribution_text") or f"Decision is {dec}"

    # 4. Redistribution & all granular permission flags
    if entry.get("redistribution_permitted") is not True:
        return False, "DISABLED_RIGHTS", "Redistribution not permitted by policy"
    perms = entry.get("permissions") or {}
    missing_perms = [k for k in REQUIRED_PERMS if perms.get(k) is not True]
    if missing_perms:
        return False, "DISABLED_RIGHTS", f"Missing required permissions: {', '.join(missing_perms)}"

    # 5. Attribution metadata presence check
    if entry.get("attribution_required") is True:
        if not (entry.get("attribution_text") or "").strip() or not (entry.get("license_uri") or "").strip():
            return False, "DISABLED_RIGHTS", "Required attribution_text or license_uri missing"

    # 6. Human rights review expiry check
    if is_review_expired(entry, today_utc):
        return False, "DISABLED_RIGHTS", f"Human rights review expired ({entry.get('next_human_review_date')})"

    # 7. Metric allowlist enforcement
    if metric_id is not None:
        allowed_metrics = entry.get("allowed_metrics") or []
        if metric_id not in allowed_metrics:
            return False, "DISABLED_RIGHTS", f"Metric {metric_id!r} not in allowed_metrics"

    # 8. Exact HTTPS host & endpoint enforcement
    if url is not None:
        p = urllib.parse.urlparse(url)
        if p.scheme != "https":
            return False, "DISABLED_RIGHTS", "Non-HTTPS endpoint denied"
        if p.hostname not in (entry.get("allowed_hosts") or []):
            return False, "DISABLED_RIGHTS", f"Host {p.hostname} not in allowed_hosts"
        if url not in (entry.get("allowed_endpoints") or []):
            return False, "DISABLED_RIGHTS", "Exact endpoint not in allowed_endpoints"

    return True, dec, "Permitted by policy"
