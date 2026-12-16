#!/usr/bin/env python3
"""Build immutable static release directory `dist/` from an explicit file allowlist and emit SHA-256 `manifest.json`."""
import argparse
import hashlib
import json
import pathlib
import shutil
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from http_client import now_iso

STATIC_ALLOWLIST = [
    "index.html",
    "robots.txt",
    "sitemap.xml",
    "LICENSE",
    "DATA_LICENSE.md",
    "NOTICE",
    "assets/favicon.svg",
    "assets/icon-192.png",
    "assets/icon-512.png",
    "assets/og-image.png",
    "assets/fonts/IBMPlexMono-400-latin-ext.woff2",
    "assets/fonts/IBMPlexMono-400-latin.woff2",
    "assets/fonts/IBMPlexMono-500-latin-ext.woff2",
    "assets/fonts/IBMPlexMono-500-latin.woff2",
    "assets/fonts/IBMPlexSans-400-latin-ext.woff2",
    "assets/fonts/IBMPlexSans-400-latin.woff2",
    "assets/fonts/IBMPlexSans-600-latin-ext.woff2",
    "assets/fonts/IBMPlexSans-600-latin.woff2",
    "assets/fonts/InstrumentSerif-400-latin-ext.woff2",
    "assets/fonts/InstrumentSerif-400-latin.woff2",
    "assets/fonts/InstrumentSerif-400i-latin-ext.woff2",
    "assets/fonts/InstrumentSerif-400i-latin.woff2",
    "assets/fonts/OFL-IBM-Plex.txt",
    "assets/fonts/OFL-Instrument-Serif.txt",
    "src/css/fonts.css",
    "src/css/style.css",
    "src/js/logic.js",
    "src/js/decision_lab.js",
    "src/js/decision_lab_view.js",
    "src/js/dom.js",
    "src/js/ui.js",
    "src/js/views.js",
    "src/js/i18n.js",
    "src/js/app.js",
]

GENERATED_ALLOWLIST = [
    "atom.xml",
    "data/earnerer.json",
    "data/network.json",
    "data/projects.json",
    "data/status.json",
    "data/history.json",
    "data/brief.json",
    "api/v3/index.json",
    "api/v3/routes.json",
    "api/v3/network.json",
    "api/v3/projects.json",
    "api/v3/status.json",
    "api/v3/brief.json",
]


def _sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def _git_sha(root):
    try:
        out = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=str(root), stderr=subprocess.DEVNULL)
        return out.decode("utf-8").strip()
    except Exception:
        return None


def build_dist(root=ROOT, data_root=None, dist_dir=None, built_at=None):
    root = pathlib.Path(root)
    data_root = pathlib.Path(data_root) if data_root else root
    dist_dir = pathlib.Path(dist_dir) if dist_dir else (root / "dist")
    built_at = built_at or now_iso()

    if dist_dir.exists():
        shutil.rmtree(dist_dir)
    dist_dir.mkdir(parents=True, exist_ok=True)

    manifest_files = []
    for rel in STATIC_ALLOWLIST:
        src = root / rel
        if not src.is_file():
            raise FileNotFoundError(f"Missing required static asset: {rel}")
        dst = dist_dir / rel
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(src, dst)
        manifest_files.append({"path": rel, "bytes": dst.stat().st_size, "sha256": _sha256(dst)})

    for rel in GENERATED_ALLOWLIST:
        src = data_root / rel
        if not src.is_file():
            raise FileNotFoundError(f"Missing required generated output: {rel}")
        dst = dist_dir / rel
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(src, dst)
        manifest_files.append({"path": rel, "bytes": dst.stat().st_size, "sha256": _sha256(dst)})

    manifest_files.sort(key=lambda x: x["path"])
    canonical = json.dumps(manifest_files, sort_keys=True, separators=(",", ":")).encode("utf-8")
    manifest_hash = hashlib.sha256(canonical).hexdigest()

    manifest = {
        "schemaVersion": "3.2.0",
        "product": "EarnErer",
        "edition": "Base",
        "canonicalBaseUrl": "https://dogukanerer.github.io/earnerer/",
        "repository": "https://github.com/dogukanerer/earnerer",
        "builtAt": built_at,
        "gitCommit": _git_sha(root),
        "fileCount": len(manifest_files),
        "manifestHash": manifest_hash,
        "files": manifest_files,
    }
    (dist_dir / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    return manifest


def main():
    parser = argparse.ArgumentParser(description="Build immutable dist/ release directory with SHA-256 manifest.json.")
    parser.add_argument("--data-root", default=None, help="Directory holding generated data/, atom.xml, api/v3/.")
    parser.add_argument("--dist-dir", default=None, help="Destination dist directory (default: <repo>/dist).")
    args = parser.parse_args()
    m = build_dist(root=ROOT, data_root=args.data_root, dist_dir=args.dist_dir)
    print(json.dumps({"fileCount": m["fileCount"], "manifestHash": m["manifestHash"], "gitCommit": m["gitCommit"]}, indent=2))


if __name__ == "__main__":
    main()
