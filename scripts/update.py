#!/usr/bin/env python3
"""CLI entrypoint for EarnErer V3.2 rights-enforced, quota-aware data pipeline."""
import argparse
import json
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))

from pipeline import run_pipeline


def main():
    parser = argparse.ArgumentParser(description="Run EarnErer V3.2 rights-enforced data pipeline.")
    parser.add_argument("--output-dir", default=None, help="Optional output root directory (defaults to repo root).")
    parser.add_argument("--live-url", default=None, help="Live published base URL to bootstrap & verify SHA-256 continuity and daily quota.")
    parser.add_argument("--force-refresh", action="store_true", help="Force external licensed refresh even if today's live snapshot already refreshed.")
    parser.add_argument("--disable-feeds", action="store_true", help="Temporary dispatch kill-switch: disable external licensed feeds and strip outputs.")
    parser.add_argument("--offline", action="store_true", help="Do not make external HTTP requests.")
    args = parser.parse_args()
    summary = run_pipeline(
        root=ROOT,
        output_dir=args.output_dir,
        disable_feeds=args.disable_feeds,
        offline=args.offline,
        force_refresh=args.force_refresh,
        live_url=args.live_url,
    )
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
