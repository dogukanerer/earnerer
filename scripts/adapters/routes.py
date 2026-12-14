"""Validator for EarnErer's own original curated opportunity routes (OWN_ORIGINAL / LINK_ONLY)."""
import json
import pathlib
from http_client import sanitize_text, validate_https_url, to_nonneg_float

ROUTES_FILE = pathlib.Path(__file__).resolve().parents[2] / "data" / "routes.json"
ALLOWED_CATS = {"bounties", "creator", "grants", "hackathons", "freelance", "ai_services", "beta_testing", "referral", "security", "incentives"}


def load(path=ROUTES_FILE):
    raw = json.loads(pathlib.Path(path).read_text(encoding="utf-8"))
    if not isinstance(raw, list) or not raw:
        raise ValueError("routes.json must be a non-empty list")
    seen, out = set(), []
    for r in raw:
        for k in ("id", "project", "platform", "category", "title", "title_tr", "desc", "desc_tr", "url", "reviewedAt"):
            if not r.get(k):
                raise ValueError(f"route {r.get('id')} missing {k}")
        if r["category"] not in ALLOWED_CATS:
            raise ValueError(f"route {r['id']} invalid category {r['category']}")
        url = validate_https_url(r["url"])
        if not url:
            raise ValueError(f"route {r['id']} invalid https url")
        rid = f"route-{sanitize_text(r['id'], 60)}"
        if rid in seen:
            raise ValueError(f"duplicate route id {rid}")
        seen.add(rid)
        cap = r.get("capital")
        cap_val = 0 if cap == 0 else (to_nonneg_float(cap) if cap is not None else None)
        out.append({
            "id": rid,
            "kind": "route",
            "source_id": r.get("policySourceId") or "curated_routes",
            "rightsState": r.get("rightsState") or "LINK_ONLY",
            "title": sanitize_text(r["title"], 140),
            "title_tr": sanitize_text(r["title_tr"], 140),
            "project": sanitize_text(r["project"], 80),
            "platform": sanitize_text(r["platform"], 60),
            "category": r["category"],
            "rewardModel": r.get("rewardModel"),
            "rewardLabel": sanitize_text(r.get("rewardLabel"), 80) or None,
            "rewardLabel_tr": sanitize_text(r.get("rewardLabel_tr"), 80) or None,
            "desc": sanitize_text(r["desc"], 420),
            "desc_tr": sanitize_text(r["desc_tr"], 420),
            "requirements": sanitize_text(r.get("requirements"), 420) or None,
            "requirements_tr": sanitize_text(r.get("requirements_tr"), 420) or None,
            "scopeWarning": sanitize_text(r.get("scopeWarning"), 260) or None,
            "scopeWarning_tr": sanitize_text(r.get("scopeWarning_tr"), 260) or None,
            "status": "closed" if r.get("closed") else "route",
            "capitalRequired": cap_val,
            "kycRequired": r.get("kyc") if isinstance(r.get("kyc"), bool) else None,
            "beginnerFriendly": r.get("beginner") if isinstance(r.get("beginner"), bool) else None,
            "followerReq": r.get("followerReq") if isinstance(r.get("followerReq"), bool) else None,
            "estimatedTime": sanitize_text(r.get("time"), 60) or None,
            "skills": [sanitize_text(s, 30) for s in (r.get("skills") or [])][:8],
            "regions": sanitize_text(r.get("regions") or "Global (verify at source)", 80),
            "url": url,
            "baseEvidence": sanitize_text(r.get("baseEvidence") or "Base ecosystem pathway", 200),
            "baseEvidence_tr": sanitize_text(r.get("baseEvidence_tr") or "Base ekosistemi yolu", 200),
            "reviewedAt": r["reviewedAt"],
            "license": "MIT (original editorial summary by EarnErer)",
        })
    return out
