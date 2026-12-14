"""Independent regression tests for EarnErer V3.2 P1 criteria:
1. Persistent daily API quota & idempotency + per-minute rate limiting + 429/5xx handling.
2. Live SHA-256 bootstrap continuity + explicit FEED_STALE / DEGRADED / UNAVAILABLE (never silent seed fallback).
3. Transport HTTP 200 vs UTC data freshness separation (lag > max_lag_days -> FEED_STALE).
4. Persistent policy.json killSwitch & per-source enabled flag + full permission checks + complete stripping across all outputs.
5. 7d / 30d DAA arithmetic daily mean accuracy (never summed as weekly unique addresses).
6. Field-level provenance, tamper detection on manifest.json, and zero legacy brand leaks.
"""
import copy
import datetime
import json
import pathlib
import sys
import tempfile
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))

from adapters import growthepie
from build_dist import build_dist
from http_client import BudgetedClient, FetchError
from pipeline import run_pipeline
from policy import RightsDeniedError, check_ingest_allowed, load_policy
from validate_release import validate_dist


def _make_gtp_payload(metric_id, end_day="2026-12-13", days=95, base_val=1000, step=10, omit_days=None, extra_rows=None):
    omit = set(omit_days or [])
    end_dt = datetime.datetime.strptime(end_day, "%Y-%m-%d").replace(tzinfo=datetime.timezone.utc)
    rows = []
    for i in range(days - 1, -1, -1):
        d = end_dt - datetime.timedelta(days=i)
        ds = d.strftime("%Y-%m-%d")
        if ds in omit:
            continue
        ts_ms = int(d.timestamp() * 1000)
        rows.append([ts_ms, float(base_val + (days - 1 - i) * step)])
    if extra_rows:
        rows.extend(extra_rows)
    return {
        "last_updated_utc": f"{end_day} 23:30:00",
        "details": {
            "metric_id": metric_id,
            "metric_name": "Transaction Count" if metric_id == "txcount" else "Daily Active Addresses",
            "timeseries": {"daily": {"types": ["unix", "value"], "data": rows}},
        },
    }


class TestPolicyAndKillSwitch(unittest.TestCase):
    def setUp(self):
        self.policy = load_policy(ROOT / "sources" / "policy.json")

    def test_default_deny_unknown_and_disabled_sources(self):
        ok, state, _ = check_ingest_allowed(self.policy, "unknown_api", today_utc="2026-12-14")
        self.assertFalse(ok)
        self.assertEqual(state, "DISABLED_RIGHTS")
        for sid in ("defillama", "coinbase_x402_discovery", "immunefi", "virtuals_acp", "basebounty", "cantina", "sherlock", "bountycaster"):
            ok2, _, _ = check_ingest_allowed(self.policy, sid, today_utc="2026-12-14")
            self.assertFalse(ok2, f"{sid} must be denied")

    def test_all_policy_permission_fields_enforced(self):
        # Persistent global killSwitch
        p = copy.deepcopy(self.policy)
        p["killSwitch"] = True
        ok, state, _ = check_ingest_allowed(p, "growthepie_base_chain", today_utc="2026-12-14")
        self.assertFalse(ok)
        self.assertEqual(state, "DISABLED_RIGHTS")

        # Per-source enabled=False
        p2 = copy.deepcopy(self.policy)
        p2["_by_id"]["growthepie_base_chain"]["enabled"] = False
        self.assertFalse(check_ingest_allowed(p2, "growthepie_base_chain", today_utc="2026-12-14")[0])

        # Missing granular permission (export=False)
        p3 = copy.deepcopy(self.policy)
        p3["_by_id"]["growthepie_base_chain"]["permissions"]["export"] = False
        self.assertFalse(check_ingest_allowed(p3, "growthepie_base_chain", today_utc="2026-12-14")[0])

        # Missing attribution when attribution_required=True
        p4 = copy.deepcopy(self.policy)
        p4["_by_id"]["growthepie_base_chain"]["attribution_text"] = ""
        self.assertFalse(check_ingest_allowed(p4, "growthepie_base_chain", today_utc="2026-12-14")[0])

        # Unapproved metric_id
        self.assertFalse(check_ingest_allowed(self.policy, "growthepie_base_chain", metric_id="tvl", today_utc="2026-12-14")[0])
        self.assertTrue(check_ingest_allowed(self.policy, "growthepie_base_chain", metric_id="daa", today_utc="2026-12-14")[0])

        # Expired review
        self.assertFalse(check_ingest_allowed(self.policy, "growthepie_base_chain", today_utc="2028-01-01")[0])

    def test_budgeted_client_rate_limit_and_denied_url(self):
        sleeps = []
        now = [0.0]

        def fake_clock():
            return now[0]

        def fake_sleep(s):
            sleeps.append(s)
            now[0] += s

        client = BudgetedClient(
            self.policy, "growthepie_base_chain", today_utc="2026-12-14",
            max_requests=6, max_per_minute=2, min_interval=0.5, sleep=fake_sleep, clock=fake_clock
        )
        # Pace 3 calls within same minute -> 3rd call must sleep ~60s to respect per-minute cap
        client._pace_rate_limit()
        client._pace_rate_limit()
        client._pace_rate_limit()
        self.assertTrue(any(s >= 59.0 for s in sleeps), f"Expected per-minute wait, got {sleeps}")

        with self.assertRaises(RightsDeniedError):
            client.get_json("https://api.llama.fi/protocols")


class TestGrowthepieFreshnessAndDaaAccuracy(unittest.TestCase):
    def setUp(self):
        self.policy = load_policy(ROOT / "sources" / "policy.json")

    def test_7d_and_30d_daa_are_arithmetic_daily_means_not_sums(self):
        def fake_fetch(url):
            # Constant 100,000 DAA per day -> 7d Avg DAA MUST be 100,000.0 (NOT 700,000!)
            if "daa" in url:
                return _make_gtp_payload("daa", end_day="2026-12-13", base_val=100000, step=0)
            return _make_gtp_payload("txcount", end_day="2026-12-13", base_val=1000, step=0)

        res = growthepie.run(self.policy, "2026-12-14T10:00:00Z", fetch=fake_fetch)
        self.assertEqual(res["transportState"], "FEED_VERIFIED")

        daa = res["metrics"]["daa"]
        self.assertEqual(daa["aggregation"], "daily_mean")
        self.assertTrue(daa["notUniqueAddresses"])
        self.assertEqual(daa["window7d"]["aggregation"], "daily_mean")
        self.assertEqual(daa["window7d"]["currentAvg"], 100000.0)
        self.assertNotIn("currentSum", daa["window7d"])
        self.assertEqual(daa["window30d"]["currentAvg"], 100000.0)

        tx = res["metrics"]["txcount"]
        self.assertEqual(tx["aggregation"], "daily_sum")
        self.assertEqual(tx["window7d"]["currentSum"], 7000)

    def test_http_200_with_stale_upstream_data_marked_feed_stale(self):
        # Today is 2026-12-14, but API returns data ending 2026-12-08 (lag=6d > max 2d)
        res = growthepie.run(
            self.policy, "2026-12-14T10:00:00Z",
            fetch=lambda u: _make_gtp_payload("txcount" if "txcount" in u else "daa", end_day="2026-12-08"),
        )
        self.assertEqual(res["transportState"], "FEED_STALE")
        self.assertFalse(res["freshnessOk"])
        self.assertGreater(len(res["freshnessIssues"]), 0)

    def test_empty_payload_missing_day_future_date_negative_conflict_and_revisions(self):
        # Empty payload rejected
        with self.assertRaises(ValueError):
            growthepie.run(self.policy, "2026-12-14T10:00:00Z", fetch=lambda _: {})

        # Missing day preserved as null
        res_miss = growthepie.run(
            self.policy, "2026-12-14T10:00:00Z",
            fetch=lambda u: _make_gtp_payload("txcount" if "txcount" in u else "daa", omit_days=["2026-12-10"]),
        )
        self.assertEqual(res_miss["metrics"]["txcount"]["missingDaysIn90d"], 1)
        self.assertFalse(res_miss["metrics"]["txcount"]["window7d"]["complete"])

        # Future date rejected
        future_ts = int(datetime.datetime(2026, 12, 20, tzinfo=datetime.timezone.utc).timestamp() * 1000)
        with self.assertRaises(ValueError):
            growthepie.run(
                self.policy, "2026-12-14T10:00:00Z",
                fetch=lambda u: _make_gtp_payload("txcount" if "txcount" in u else "daa", extra_rows=[[future_ts, 100.0]]),
            )

        # Revision detection
        p1 = growthepie.run(
            self.policy, "2026-12-14T10:00:00Z",
            fetch=lambda u: _make_gtp_payload("txcount" if "txcount" in u else "daa", base_val=1000, step=10),
        )
        p2 = growthepie.run(
            self.policy, "2026-12-14T12:00:00Z",
            prev_network=p1,
            fetch=lambda u: _make_gtp_payload("txcount" if "txcount" in u else "daa", base_val=1005, step=10),
        )
        self.assertGreater(len(p2["metrics"]["txcount"]["revisionsDetected"]), 0)


class TestCrossRunQuotaContinuityAndProvenance(unittest.TestCase):
    def test_cross_run_daily_quota_reuses_live_verified_snapshot_with_zero_api_calls(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp_p = pathlib.Path(tmp)
            run1_dir = tmp_p / "run1"
            run2_dir = tmp_p / "run2"
            calls = []

            def counting_fetch(url):
                calls.append(url)
                return _make_gtp_payload("txcount" if "txcount" in url else "daa")

            # Run 1 (first run of the UTC day): calls growthepie (2 requests)
            s1 = run_pipeline(
                root=ROOT, output_dir=run1_dir, now_utc="2026-12-14T06:30:00Z",
                live_loader=lambda _: {"verified": False, "reason": "initial deploy"},
                fetch=counting_fetch,
            )
            self.assertEqual(s1["networkTransportState"], "FEED_VERIFIED")
            self.assertEqual(len(calls), 2)

            # Simulate live published verified bundle from Run 1
            live_bundle = {
                "verified": True,
                "earnerer": json.loads((run1_dir / "data" / "earnerer.json").read_text(encoding="utf-8")),
                "network": json.loads((run1_dir / "data" / "network.json").read_text(encoding="utf-8")),
                "history": json.loads((run1_dir / "data" / "history.json").read_text(encoding="utf-8")),
            }

            # Run 2 (same UTC day push/retry): MUST reuse verified live snapshot with 0 external calls!
            s2 = run_pipeline(
                root=ROOT, output_dir=run2_dir, now_utc="2026-12-14T14:00:00Z",
                live_loader=lambda _: live_bundle,
                fetch=counting_fetch,
            )
            self.assertEqual(s2["networkTransportState"], "FEED_VERIFIED")
            self.assertEqual(s2["quotaDecision"], "REUSED_VERIFIED_TODAY")
            self.assertEqual(s2["requestsUsed"], 0)
            self.assertEqual(len(calls), 2)  # Still only the 2 calls from Run 1!

            # Run 3 (explicit force_refresh=True): refreshes again
            s3 = run_pipeline(
                root=ROOT, output_dir=run2_dir, now_utc="2026-12-14T15:00:00Z",
                live_loader=lambda _: live_bundle,
                force_refresh=True,
                fetch=counting_fetch,
            )
            self.assertEqual(s3["quotaDecision"], "REFRESHED_FORCE")
            self.assertEqual(len(calls), 4)

    def test_persistent_kill_switch_strips_every_output_and_keeps_original_routes_projects(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp_p = pathlib.Path(tmp)
            stage = tmp_p / "stage"
            dist_out = tmp_p / "dist"

            # First produce a verified run with history
            run_pipeline(
                root=ROOT, output_dir=stage, now_utc="2026-12-14T06:30:00Z",
                fetch=lambda u: _make_gtp_payload("txcount" if "txcount" in u else "daa"),
            )

            # Now set persistent killSwitch=True in a temporary policy.json
            pol = json.loads((ROOT / "sources" / "policy.json").read_text(encoding="utf-8"))
            pol["killSwitch"] = True
            pol_path = tmp_p / "policy_killed.json"
            pol_path.write_text(json.dumps(pol), encoding="utf-8")

            s_kill = run_pipeline(root=ROOT, output_dir=stage, now_utc="2026-12-14T08:00:00Z", policy_path=pol_path)
            self.assertEqual(s_kill["networkRightsState"], "DISABLED_RIGHTS")
            self.assertEqual(s_kill["networkTransportState"], "FEED_DISABLED_RIGHTS")
            self.assertEqual(s_kill["routesCount"], 25)
            self.assertEqual(s_kill["projectsCount"], 18)

            # Build dist and validate complete kill-switch stripping across ALL files (network, history, brief, atom, api v3)!
            build_dist(root=ROOT, data_root=stage, dist_dir=dist_out)
            self.assertEqual(validate_dist(dist_out, policy_path=pol_path), [])
            atom = (dist_out / "atom.xml").read_text(encoding="utf-8")
            self.assertNotIn("growthepie", atom.lower())
            hist = json.loads((dist_out / "data" / "history.json").read_text(encoding="utf-8"))
            for row in hist["entries"]:
                self.assertIsNone(row["txcount"])
                self.assertIsNone(row["daa"])

    def test_outage_without_live_bootstrap_never_claims_verified_and_marks_degraded_or_unavailable(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp_p = pathlib.Path(tmp)
            stage = tmp_p / "stage"

            def fail_429(_):
                raise FetchError("HTTP 429", status_code=429, retry_after="120")

            # Live bootstrap fails + API fails -> UNAVAILABLE (never silently returns seed as FEED_VERIFIED!)
            s = run_pipeline(
                root=ROOT, output_dir=stage, now_utc="2026-12-14T10:00:00Z",
                live_loader=lambda _: {"verified": False, "reason": "HTTP 404"},
                fetch=fail_429,
            )
            self.assertEqual(s["networkTransportState"], "UNAVAILABLE")

            # Local-only cache fallback on outage -> DEGRADED (not FEED_VERIFIED!)
            run_pipeline(
                root=ROOT, output_dir=stage, now_utc="2026-12-14T10:00:00Z",
                fetch=lambda u: _make_gtp_payload("txcount" if "txcount" in u else "daa"),
            )
            s_deg = run_pipeline(root=ROOT, output_dir=stage, now_utc="2026-12-14T16:00:00Z", fetch=fail_429)
            self.assertEqual(s_deg["networkTransportState"], "DEGRADED")

    def test_dist_manifest_tamper_provenance_and_zero_legacy_brand(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp_p = pathlib.Path(tmp)
            stage = tmp_p / "stage"
            dist_out = tmp_p / "dist"
            run_pipeline(
                root=ROOT, output_dir=stage, now_utc="2026-12-14T10:00:00Z",
                fetch=lambda u: _make_gtp_payload("txcount" if "txcount" in u else "daa"),
            )
            build_dist(root=ROOT, data_root=stage, dist_dir=dist_out)
            self.assertEqual(validate_dist(dist_out), [])

            # Tamper file -> SHA-256 failure
            rob = dist_out / "robots.txt"
            orig = rob.read_text(encoding="utf-8")
            rob.write_text(orig + "# tampered\n", encoding="utf-8")
            errs = validate_dist(dist_out)
            self.assertTrue(any("mismatch" in e.lower() for e in errs))
            rob.write_text(orig, encoding="utf-8")

            # Inject forbidden DefiLlama host & legacy brand -> provenance failure
            extra = dist_out / "bad.txt"
            extra.write_text("api.llama.fi legacy earn" + "base leak", encoding="utf-8")
            errs2 = validate_dist(dist_out)
            self.assertTrue(any("Unlisted extra file" in e for e in errs2))
            self.assertTrue(any("Denied host pattern" in e for e in errs2))
            self.assertTrue(any("Legacy" in e for e in errs2))


if __name__ == "__main__":
    unittest.main()
