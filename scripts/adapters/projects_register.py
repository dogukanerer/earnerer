"""Validator for EarnErer's independently authored Base project register (OWN_ORIGINAL)."""
import json
import pathlib
from http_client import sanitize_text, validate_https_url

REGISTER_FILE = pathlib.Path(__file__).resolve().parents[2] / "data" / "projects_register.json"
ALLOWED_CONF = {"high", "medium"}


def load(path=REGISTER_FILE):
    raw = json.loads(pathlib.Path(path).read_text(encoding="utf-8"))
    if not isinstance(raw, list) or not raw:
        raise ValueError("projects_register.json must be a non-empty list")
    seen, out = set(), []
    for p in raw:
        for k in ("id", "name", "category", "summary", "summary_tr", "website", "baseEvidence", "baseEvidence_tr", "contribute", "contribute_tr", "confidence", "reviewedAt"):
            if not p.get(k):
                raise ValueError(f"project {p.get('id')} missing {k}")
        if p["confidence"] not in ALLOWED_CONF:
            raise ValueError(f"project {p['id']} invalid confidence")
        web = validate_https_url(p["website"])
        if not web:
            raise ValueError(f"project {p['id']} invalid website")
        pid = sanitize_text(p["id"], 60)
        if pid in seen:
            raise ValueError(f"duplicate project id {pid}")
        seen.add(pid)
        docs = validate_https_url(p.get("docsUrl")) if p.get("docsUrl") else None
        repo = validate_https_url(p.get("repoUrl")) if p.get("repoUrl") else None
        out.append({
            "id": pid,
            "source_id": "curated_projects",
            "rightsState": "OWN_ORIGINAL",
            "name": sanitize_text(p["name"], 60),
            "category": sanitize_text(p["category"], 30),
            "summary": sanitize_text(p["summary"], 300),
            "summary_tr": sanitize_text(p["summary_tr"], 300),
            "website": web,
            "docsUrl": docs,
            "repoUrl": repo,
            "baseEvidence": sanitize_text(p["baseEvidence"], 200),
            "baseEvidence_tr": sanitize_text(p["baseEvidence_tr"], 200),
            "contribute": sanitize_text(p["contribute"], 240),
            "contribute_tr": sanitize_text(p["contribute_tr"], 240),
            "relatedRoutes": [sanitize_text(x, 60) for x in (p.get("relatedRoutes") or [])][:6],
            "confidence": p["confidence"],
            "reviewedAt": p["reviewedAt"],
            "license": "MIT (original independent factual register by EarnErer)",
        })
    return out
