"""Opt-in live smoke test hitting ONLY policy-approved growthepie Base endpoints (2 calls max).
Run explicitly with: EARNERER_LIVE=1 python3 -m unittest tests/test_approved_smoke.py
"""
import os
import pathlib
import sys
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))

from adapters import growthepie
from http_client import now_iso
from policy import load_policy


@unittest.skipUnless(os.environ.get("EARNERER_LIVE") == "1", "Set EARNERER_LIVE=1 to run approved live smoke test")
class TestApprovedLiveSmoke(unittest.TestCase):
    def test_growthepie_live_base_metrics(self):
        policy = load_policy(ROOT / "sources" / "policy.json")
        res = growthepie.run(policy, now_iso())
        self.assertEqual(res["rightsState"], "LICENSED")
        self.assertIn(res["transportState"], ("FEED_VERIFIED", "FEED_STALE"))
        self.assertEqual(res["requestsUsed"], 2)
        for key in ("txcount", "daa"):
            m = res["metrics"][key]
            self.assertEqual(len(m["daily90d"]), 90)
            self.assertIsNotNone(m["latestCompleteDay"])
            self.assertGreater(m["latestCompleteDay"]["value"], 0)
        self.assertEqual(res["metrics"]["daa"]["aggregation"], "daily_mean")
        self.assertTrue(res["metrics"]["daa"]["notUniqueAddresses"])
        self.assertIn("CC BY 4.0", res["license"]["attribution"])


if __name__ == "__main__":
    unittest.main()
