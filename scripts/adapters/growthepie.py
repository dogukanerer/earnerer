"""growthepie CC BY 4.0 adapter for Base chain-level complete UTC daily `txcount` and `daa`.

Data provenance & third-party exclusion note:
- Uses ONLY Base chain-level `txcount` and `daa` from growthepie (`api.growthepie.com`).
- Neither `txcount` nor `daa` depends on DefiLlama or other excluded third-party datasets; both are
  growthepie's own chain-level RPC/indexer aggregates licensed under CC BY 4.0.

Transport vs. Freshness separation:
- HTTP 200 alone is NOT sufficient for `FEED_VERIFIED`.
- Rejects empty payloads, malformed schemas, future dates, negative/non-finite numbers, and conflicting duplicates.
- Enforces `freshness_max_lag_days` against `today_utc`: if `latestCompleteDay` is missing or older than
  `freshness_max_lag_days`, returns `transportState = "FEED_STALE"` even when HTTP 200 succeeded.

Metric accuracy (7d / 30d DAA):
- `txcount` uses comparable full-window `daily_sum` (`currentSum`, `previousSum`).
- `daa` (Daily Active Addresses) MUST NOT be summed as weekly/monthly unique addresses; it uses
  comparable full-window `daily_mean` (`currentAvg`, `previousAvg`, `notUniqueAddresses: True`) —
  i.e. 7-Day Average Daily Active Addresses (7d Avg DAA) and 30-Day Average DAA (30d Avg DAA).
"""
import datetime
from http_client import BudgetedClient, parse_utc_iso, to_nonneg_float
from policy import RightsDeniedError, check_ingest_allowed

SOURCE_ID = "growthepie_base_chain"
ENDPOINTS = {
    "txcount": "https://api.growthepie.com/v1/metrics/chains/base/txcount.json",
    "daa": "https://api.growthepie.com/v1/metrics/chains/base/daa.json",
}
UNITS = {"txcount": "transactions_per_utc_day", "daa": "active_addresses_per_utc_day"}
AGGREGATION = {"txcount": "daily_sum", "daa": "daily_mean"}
WINDOW_DAYS = 90


def _parse_series(payload, metric_key, today_utc):
    if not isinstance(payload, dict) or not payload:
        raise ValueError(f"growthepie {metric_key}: empty or non-object payload")
    details = payload.get("details")
    if not isinstance(details, dict):
        raise ValueError(f"growthepie {metric_key}: missing details")
    if details.get("metric_id") != metric_key:
        raise ValueError(f"growthepie {metric_key}: metric_id mismatch ({details.get('metric_id')!r})")
    daily = ((details.get("timeseries") or {}).get("daily") or {})
    types = daily.get("types")
    rows = daily.get("data")
    if types != ["unix", "value"] or not isinstance(rows, list) or len(rows) == 0:
        raise ValueError(f"growthepie {metric_key}: unexpected or empty daily schema ({types!r})")

    source_updated = parse_utc_iso(payload.get("last_updated_utc"))
    if source_updated and source_updated[:10] > today_utc:
        raise ValueError(f"growthepie {metric_key}: future last_updated_utc {source_updated}")

    by_day = {}
    for row in rows:
        if not isinstance(row, list) or len(row) != 2:
            raise ValueError(f"growthepie {metric_key}: malformed row")
        iso = parse_utc_iso(row[0])
        if not iso:
            raise ValueError(f"growthepie {metric_key}: invalid timestamp {row[0]!r}")
        day = iso[:10]
        if day > today_utc:
            raise ValueError(f"growthepie {metric_key}: future day {day} > {today_utc}")
        if day == today_utc:
            continue  # Exclude incomplete current UTC day
        val = to_nonneg_float(row[1])
        if val is None:
            raise ValueError(f"growthepie {metric_key}: invalid negative/nonfinite value {row[1]!r} on {day}")
        val_int = round(val)
        if day in by_day and by_day[day] != val_int:
            raise ValueError(f"growthepie {metric_key}: conflicting duplicate row for {day}")
        by_day[day] = val_int

    if not by_day:
        raise ValueError(f"growthepie {metric_key}: zero complete UTC day rows")

    return {"sourceUpdatedAt": source_updated, "metricName": details.get("metric_name") or metric_key, "byDay": by_day}


def _build_90d_calendar(by_day, today_utc):
    """Build exact last 90 complete UTC days ending yesterday (missing days = None, never interpolated)."""
    today_dt = datetime.datetime.strptime(today_utc, "%Y-%m-%d").date()
    end_day = today_dt - datetime.timedelta(days=1)
    days = []
    for i in range(WINDOW_DAYS - 1, -1, -1):
        d = (end_day - datetime.timedelta(days=i)).isoformat()
        days.append({"date": d, "value": by_day.get(d)})
    return days


def _comparable_window(days, size, mode):
    """Compare last `size` complete days vs immediately preceding `size` complete days.
    - mode == 'daily_sum' (txcount): sums complete days (`currentSum`, `previousSum`).
    - mode == 'daily_mean' (daa): arithmetic daily average (`currentAvg`, `previousAvg`, `notUniqueAddresses: True`).
    Requires full non-null coverage in BOTH windows; percentage from 0 is None.
    """
    is_mean = mode == "daily_mean"
    empty = {
        "days": size,
        "aggregation": mode,
        "notUniqueAddresses": is_mean,
        "delta": None,
        "pctChange": None,
        "complete": False,
        **({"currentAvg": None, "previousAvg": None} if is_mean else {"currentSum": None, "previousSum": None}),
    }
    if len(days) < size * 2:
        return empty
    cur_slice = days[-size:]
    prev_slice = days[-2 * size:-size]
    if any(x["value"] is None for x in cur_slice) or any(x["value"] is None for x in prev_slice):
        return empty

    cur_sum = sum(x["value"] for x in cur_slice)
    prev_sum = sum(x["value"] for x in prev_slice)
    if is_mean:
        cur_val = round(cur_sum / size, 1)
        prev_val = round(prev_sum / size, 1)
        delta = round(cur_val - prev_val, 1)
        pct = round(((cur_val - prev_val) / prev_val) * 100, 2) if prev_val > 0 else None
        return {
            "days": size,
            "aggregation": "daily_mean",
            "notUniqueAddresses": True,
            "label": f"{size}d Avg DAA (daily mean; not unique addresses)",
            "label_tr": f"{size}g Ort. DAA (günlük ortalama; benzersiz adres değildir)",
            "currentAvg": cur_val,
            "previousAvg": prev_val,
            "delta": delta,
            "pctChange": pct,
            "complete": True,
            "rangeCurrent": [cur_slice[0]["date"], cur_slice[-1]["date"]],
            "rangePrevious": [prev_slice[0]["date"], prev_slice[-1]["date"]],
        }
    delta = cur_sum - prev_sum
    pct = round((delta / prev_sum) * 100, 2) if prev_sum > 0 else None
    return {
        "days": size,
        "aggregation": "daily_sum",
        "notUniqueAddresses": False,
        "label": f"{size}d Total Transactions",
        "label_tr": f"{size}g Toplam İşlem",
        "currentSum": cur_sum,
        "previousSum": prev_sum,
        "delta": delta,
        "pctChange": pct,
        "complete": True,
        "rangeCurrent": [cur_slice[0]["date"], cur_slice[-1]["date"]],
        "rangePrevious": [prev_slice[0]["date"], prev_slice[-1]["date"]],
    }


def _detect_revisions(prev_days, cur_days):
    if not prev_days:
        return []
    prev_map = {d["date"]: d["value"] for d in prev_days if isinstance(d, dict) and d.get("value") is not None}
    revs = []
    for d in cur_days:
        dt, val = d["date"], d["value"]
        if dt in prev_map and val is not None and prev_map[dt] != val:
            revs.append({"date": dt, "previous": prev_map[dt], "current": val})
    return revs


def _lag_days(latest_date_str, today_utc):
    if not latest_date_str:
        return None
    d_latest = datetime.datetime.strptime(latest_date_str, "%Y-%m-%d").date()
    d_today = datetime.datetime.strptime(today_utc, "%Y-%m-%d").date()
    return (d_today - d_latest).days


def run(policy, now_utc, prev_network=None, fetch=None):
    today_utc = now_utc[:10]
    entry = policy["_by_id"][SOURCE_ID]
    rb = entry.get("rate_budget") or {}
    max_req = rb.get("max_requests_per_run", 6)
    max_rpm = rb.get("max_requests_per_minute", 8)
    max_lag_days = int(entry.get("freshness_max_lag_days") or 2)

    client = None if fetch else BudgetedClient(
        policy, SOURCE_ID, today_utc=today_utc, max_requests=max_req, max_per_minute=max_rpm
    )

    metrics_out = {}
    revisions = {}
    freshness_issues = []
    prev_metrics = (prev_network or {}).get("metrics") or {}

    for key, url in ENDPOINTS.items():
        ok, state, reason = check_ingest_allowed(policy, SOURCE_ID, url=url, metric_id=key, today_utc=today_utc)
        if not ok:
            raise RightsDeniedError(f"[{state}] {reason}")
        raw = fetch(url) if fetch else client.get_json(url, metric_id=key)
        parsed = _parse_series(raw, key, today_utc)
        cal = _build_90d_calendar(parsed["byDay"], today_utc)
        latest_complete = next((d for d in reversed(cal) if d["value"] is not None), None)
        missing_count = sum(1 for d in cal if d["value"] is None)
        lag = _lag_days(latest_complete["date"], today_utc) if latest_complete else None
        is_fresh = lag is not None and lag <= max_lag_days
        if not is_fresh:
            freshness_issues.append(
                f"{key} latest complete UTC day is {latest_complete['date'] if latest_complete else 'missing'} (lag={lag}d > max {max_lag_days}d)"
            )

        prev_cal = (prev_metrics.get(key) or {}).get("daily90d")
        revs = _detect_revisions(prev_cal, cal)
        revisions[key] = revs
        agg = AGGREGATION[key]
        metrics_out[key] = {
            "metricId": key,
            "metricName": parsed["metricName"],
            "unit": UNITS[key],
            "aggregation": agg,
            "notUniqueAddresses": key == "daa",
            "endpoint": url,
            "sourceUpdatedAt": parsed["sourceUpdatedAt"],
            "observedAt": now_utc,
            "latestCompleteDay": latest_complete,
            "freshnessLagDays": lag,
            "freshnessOk": is_fresh,
            "missingDaysIn90d": missing_count,
            "window7d": _comparable_window(cal, 7, agg),
            "window30d": _comparable_window(cal, 30, agg),
            "daily90d": cal,
            "revisionsDetected": revs,
        }

    transport_state = "FEED_VERIFIED" if not freshness_issues else "FEED_STALE"

    return {
        "source_id": SOURCE_ID,
        "rightsState": "LICENSED",
        "transportState": transport_state,
        "freshnessOk": not freshness_issues,
        "freshnessIssues": freshness_issues,
        "freshnessMaxLagDays": max_lag_days,
        "chain": "base",
        "observedAt": now_utc,
        "license": {
            "name": entry["license_version"],
            "uri": entry["license_uri"],
            "termsUrl": entry["evidence_url"],
            "dataLicenseDoc": "DATA_LICENSE.md",
            "thirdPartyDependencyNote": entry.get("third_party_dependency_note"),
            "attribution": entry["attribution_text"],
            "note": "Chain-wide transaction counts and daily active address averages measure Base L2 network activity only — NOT agent counts, job counts, weekly unique human users, or user income.",
        },
        "requestsUsed": client.requests_made if client else len(ENDPOINTS),
        "metrics": metrics_out,
        "revisions": revisions,
    }
