#!/usr/bin/env python3
"""Release provenance, field-level lineage, policy, schema, brand-hygiene, and SHA-256 manifest validator for EarnErer V3.2."""
import argparse
import hashlib
import json
import pathlib
import re
import sys
import xml.etree.ElementTree as ET

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from policy import load_policy

TEXT_EXTS = {".html", ".js", ".css", ".json", ".xml", ".txt", ".svg", ".md"}
FORBIDDEN_DIST_PATHS = [
    "api/v1/index.json",
    "api/v2/index.json",
    "data/snapshot.json",
    "data/agents.json",
    "data/agent_history.json",
    ".well-known/farcaster.json",
    "assets/fonts/OFL.txt",
]
FORBIDDEN_PROJECT_KEYS = {"tvl", "tvlUsd", "fees24h", "revenue24h", "defillamaId", "defillamaSlug", "mcap", "rank"}


def _sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def validate_dist(dist_dir, policy_path=ROOT / "sources" / "policy.json"):
    dist = pathlib.Path(dist_dir)
    errors = []
    if not dist.is_dir():
        return [f"dist directory not found: {dist}"]

    # 1. Policy registry validation
    try:
        policy = load_policy(policy_path)
    except Exception as e:
        return [f"Policy load error: {e}"]
    policy_ids = set(policy["_by_id"].keys())

    # 2. Manifest & SHA-256 tamper verification
    manifest_path = dist / "manifest.json"
    if not manifest_path.is_file():
        return ["Missing dist/manifest.json"]
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    files = manifest.get("files")
    if not isinstance(files, list) or not files:
        errors.append("manifest.json has empty files list")
    else:
        canonical = json.dumps(sorted(files, key=lambda x: x["path"]), sort_keys=True, separators=(",", ":")).encode("utf-8")
        if hashlib.sha256(canonical).hexdigest() != manifest.get("manifestHash"):
            errors.append("manifest.json manifestHash mismatch (tampered manifest)")

        expected = set()
        for entry in files:
            rel = entry["path"]
            expected.add(rel)
            fp = dist / rel
            if not fp.is_file():
                errors.append(f"Manifest file missing: {rel}")
                continue
            if fp.stat().st_size != entry["bytes"]:
                errors.append(f"Size mismatch for {rel}: expected {entry['bytes']}, got {fp.stat().st_size}")
            if _sha256(fp) != entry["sha256"]:
                errors.append(f"SHA-256 mismatch for {rel}")

        for fp in dist.rglob("*"):
            if fp.is_file():
                rel = fp.relative_to(dist).as_posix()
                if rel != "manifest.json" and rel not in expected:
                    errors.append(f"Unlisted extra file in dist/: {rel}")

    # 3. Forbidden legacy paths must not exist
    for rel in FORBIDDEN_DIST_PATHS:
        if (dist / rel).exists():
            errors.append(f"Forbidden legacy artifact present in dist/: {rel}")

    # 4. Required license & notice files
    for req_file in ("LICENSE", "DATA_LICENSE.md", "NOTICE", "assets/fonts/OFL-IBM-Plex.txt", "assets/fonts/OFL-Instrument-Serif.txt"):
        if not (dist / req_file).is_file():
            errors.append(f"Missing required license/notice file: {req_file}")

    # 5. Field-level provenance, schema, metric accuracy, kill-switch & XML validation
    try:
        earnerer = json.loads((dist / "data" / "earnerer.json").read_text(encoding="utf-8"))
        network = json.loads((dist / "data" / "network.json").read_text(encoding="utf-8"))
        projects = json.loads((dist / "data" / "projects.json").read_text(encoding="utf-8"))
        status = json.loads((dist / "data" / "status.json").read_text(encoding="utf-8"))
        history = json.loads((dist / "data" / "history.json").read_text(encoding="utf-8"))
        brief = json.loads((dist / "data" / "brief.json").read_text(encoding="utf-8"))
        api_net = json.loads((dist / "api" / "v3" / "network.json").read_text(encoding="utf-8"))
        atom_txt = (dist / "atom.xml").read_text(encoding="utf-8")
        ET.fromstring(atom_txt)

        if earnerer.get("schemaVersion") != "3.2.0" or earnerer.get("brand") != "EarnErer":
            errors.append("data/earnerer.json invalid schemaVersion or brand")
        if status.get("defaultDecision") != "DENY":
            errors.append("data/status.json missing defaultDecision=DENY")

        # Field-level provenance on curated routes
        routes = earnerer.get("routes") or []
        if len(routes) < 20:
            errors.append(f"data/earnerer.json routes count unexpectedly low: {len(routes)}")
        for r in routes:
            if r.get("source_id") not in policy_ids:
                errors.append(f"Route {r.get('id')} has unapproved source_id {r.get('source_id')!r}")
            if r.get("rightsState") not in ("OWN_ORIGINAL", "LINK_ONLY"):
                errors.append(f"Route {r.get('id')} has unexpected rightsState {r.get('rightsState')!r}")

        # Field-level provenance on independent projects (zero DefiLlama keys)
        proj_list = projects.get("projects") or []
        if len(proj_list) < 15:
            errors.append(f"data/projects.json count unexpectedly low: {len(proj_list)}")
        for p in proj_list:
            if p.get("source_id") != "curated_projects" or p.get("rightsState") != "OWN_ORIGINAL":
                errors.append(f"Project {p.get('id')} provenance mismatch")
            bad_keys = FORBIDDEN_PROJECT_KEYS.intersection(p.keys())
            if bad_keys:
                errors.append(f"Project {p.get('id')} contains forbidden third-party metric keys: {sorted(bad_keys)}")

        # Network provenance, DAA daily_mean accuracy, and kill-switch completeness
        net_disabled = network.get("rightsState") != "LICENSED" or network.get("transportState") == "FEED_DISABLED_RIGHTS"
        if net_disabled:
            if network.get("metrics") or (api_net.get("network") or {}).get("metrics"):
                errors.append("Kill-switch/disabled network source still has metrics in network.json or api/v3/network.json")
            if (earnerer.get("networkSummary") or {}).get("metrics"):
                errors.append("Kill-switch/disabled network source still has metrics in earnerer.json")
            for h_row in (history.get("entries") or []):
                if h_row.get("txcount") is not None or h_row.get("daa") is not None:
                    errors.append("Kill-switch/disabled network source still has numeric observations in history.json")
            if "growthepie" in atom_txt.lower() or "growthepie" in (brief.get("summary") or "").lower():
                errors.append("Kill-switch/disabled network source still referenced in brief.json or atom.xml")
        elif network.get("metrics"):
            allowed_metrics = set((policy["_by_id"]["growthepie_base_chain"].get("allowed_metrics") or []))
            extra_m = set(network["metrics"].keys()) - allowed_metrics
            if extra_m:
                errors.append(f"Unapproved metrics in network.json: {sorted(extra_m)}")
            attr = ((network.get("license") or {}).get("attribution") or "")
            if "growthepie" not in attr.lower() or "cc by 4.0" not in attr.lower():
                errors.append("data/network.json missing required CC BY 4.0 growthepie attribution")
            daa_m = network["metrics"].get("daa") or {}
            if daa_m.get("aggregation") != "daily_mean" or not daa_m.get("notUniqueAddresses"):
                errors.append("DAA metric must declare aggregation='daily_mean' and notUniqueAddresses=True")
            w7 = daa_m.get("window7d") or {}
            if w7.get("aggregation") != "daily_mean" or "currentSum" in w7:
                errors.append("DAA window7d must use daily_mean (currentAvg), never summed currentSum")
    except Exception as e:
        errors.append(f"Schema/Provenance/XML validation failed: {e}")

    # 6. Negative provenance, egress, zero localStorage.clear(), and zero legacy-brand/forbidden-platform hygiene scan
    denied_patterns = [p.lower() for p in (policy.get("deniedHostPatterns") or [])]
    legacy_brand_re = re.compile("earn" + "base", re.IGNORECASE)
    forbidden_ui_re = re.compile(
        "|".join([
            "poly" + "market", "defi" + "llama", "coin" + "gecko", "mer" + "kl",
            "mor" + "pho", "bin" + "ance", "pancake" + "swap", "glass" + "node",
        ]),
        re.IGNORECASE,
    )
    for fp in dist.rglob("*"):
        if not fp.is_file():
            continue
        if fp.suffix.lower() not in TEXT_EXTS and fp.name not in ("LICENSE", "NOTICE"):
            continue
        rel = fp.relative_to(dist).as_posix()
        txt = fp.read_text(encoding="utf-8", errors="replace")
        low = txt.lower()
        for pat in denied_patterns:
            if pat in low:
                errors.append(f"Denied host pattern {pat!r} found in dist/{rel}")
        if rel.startswith("src/js/") and "api.growthepie.com" in low:
            errors.append(f"Direct third-party API host found in browser JS dist/{rel}")
        if rel.startswith("src/js/") and "localstorage.clear(" in low:
            errors.append(f"Forbidden localStorage.clear() found in browser JS dist/{rel}")
        if (rel.startswith("src/") or rel in ("index.html", "data/projects.json")) and forbidden_ui_re.search(txt):
            errors.append(f"Forbidden platform reference found in dist/{rel}")
        if legacy_brand_re.search(txt):
            errors.append(f"Legacy brand reference leaked in dist/{rel}")

    return errors


def main():
    parser = argparse.ArgumentParser(description="Validate EarnErer V3.2 immutable dist/ release.")
    parser.add_argument("--dist-dir", default=str(ROOT / "dist"), help="Path to dist directory.")
    args = parser.parse_args()
    errs = validate_dist(args.dist_dir)
    if errs:
        print("RELEASE VALIDATION FAILED:", file=sys.stderr)
        for e in errs:
            print(f"  - {e}", file=sys.stderr)
        sys.exit(1)
    print(f"RELEASE VALIDATION PASSED: {args.dist_dir}")


if __name__ == "__main__":
    main()
