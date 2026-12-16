"""Unit test wrapper for EarnErer V4 60-digit Decimal parity verifier and build integrity."""
import pathlib
import sys
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))

import reproduce


class TestDecisionLabDecimalParity(unittest.TestCase):
    def test_60_digit_decimal_js_parity(self):
        summary = reproduce.run_parity_verification(seed=20261216, random_per_module=150)
        self.assertEqual(summary["status"], "PASS")
        self.assertGreaterEqual(summary["precisionDigits"], 50)
        self.assertGreaterEqual(summary["totalCases"], 470)
        self.assertEqual(summary["byModule"]["airdrop"], 161)
        self.assertEqual(summary["byModule"]["dilution"], 159)
        self.assertEqual(summary["byModule"]["unlock"], 158)
        self.assertGreaterEqual(summary["byModule"]["invalid"], 12)


if __name__ == "__main__":
    unittest.main()
