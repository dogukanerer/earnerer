"""Stdlib-only HTTPS client with policy egress enforcement, per-minute rate limit, bounded retry/backoff,
no-redirect escape, and SHA-256-verified live bundle bootstrapper.
"""
import collections
import datetime
import hashlib
import ipaddress
import json
import re
import time
import urllib.error
import urllib.parse
import urllib.request

from policy import RightsDeniedError, check_ingest_allowed

UA = "EarnErer/3.2 (+https://github.com/dogukanerer/earnerer)"
_TAG = re.compile(r"<[^>]*>")
_CTRL = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
_WS = re.compile(r"\s+")


class FetchError(Exception):
    def __init__(self, msg, status_code=None, retry_after=None):
        super().__init__(msg)
        self.status_code = status_code
        self.retry_after = retry_after


class _NoRedirectHandler(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise FetchError(f"Unexpected redirect ({code}) blocked by egress policy", status_code=code)


class BudgetedClient:
    """Enforces per-run request cap, per-minute sliding-window rate limit, policy allowlist,
    sequential politeness, bounded exponential backoff on 5xx/network errors, and immediate 403/429 abort.
    """

    def __init__(
        self,
        policy,
        source_id,
        today_utc,
        max_requests=6,
        max_per_minute=8,
        min_interval=0.5,
        max_bytes=2_000_000,
        timeout=15,
        sleep=time.sleep,
        clock=time.monotonic,
    ):
        self.policy = policy
        self.source_id = source_id
        self.today_utc = today_utc
        self.max_requests = max_requests
        self.max_per_minute = max(1, int(max_per_minute))
        self.min_interval = float(min_interval)
        self.max_bytes = max_bytes
        self.timeout = timeout
        self.sleep = sleep
        self.clock = clock
        self.requests_made = 0
        self._recent_ts = collections.deque()
        self.opener = urllib.request.build_opener(_NoRedirectHandler())

    def _pace_rate_limit(self):
        now = self.clock()
        while self._recent_ts and (now - self._recent_ts[0]) >= 60.0:
            self._recent_ts.popleft()
        if len(self._recent_ts) >= self.max_per_minute:
            wait = 60.0 - (now - self._recent_ts[0]) + 0.05
            if wait > 0:
                self.sleep(wait)
            now = self.clock()
            while self._recent_ts and (now - self._recent_ts[0]) >= 60.0:
                self._recent_ts.popleft()
        elif self._recent_ts:
            gap = now - self._recent_ts[-1]
            if gap < self.min_interval:
                self.sleep(self.min_interval - gap)
        self._recent_ts.append(self.clock())

    def get_json(self, url, metric_id=None):
        ok, state, reason = check_ingest_allowed(
            self.policy, self.source_id, url=url, metric_id=metric_id, today_utc=self.today_utc
        )
        if not ok:
            raise RightsDeniedError(f"[{state}] {reason}: {url}")
        if self.requests_made >= self.max_requests:
            raise FetchError(f"Request budget exhausted ({self.max_requests})")

        last_err = None
        for attempt in range(3):
            if self.requests_made >= self.max_requests:
                break
            self._pace_rate_limit()
            self.requests_made += 1
            req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json"}, method="GET")
            try:
                with self.opener.open(req, timeout=self.timeout) as r:
                    raw = r.read(self.max_bytes + 1)
                    if len(raw) > self.max_bytes:
                        raise FetchError("Response exceeded max_bytes limit")
                    return json.loads(raw)
            except urllib.error.HTTPError as e:
                ra = e.headers.get("Retry-After") if e.headers else None
                if e.code in (403, 429):
                    raise FetchError(f"HTTP {e.code} (aborted per fair-use policy)", status_code=e.code, retry_after=ra) from e
                if 500 <= e.code < 600 and attempt < 2 and self.requests_made < self.max_requests:
                    last_err = e
                    self.sleep(1.5 * (2 ** attempt))
                    continue
                raise FetchError(f"HTTP {e.code}", status_code=e.code) from e
            except (urllib.error.URLError, TimeoutError, ConnectionError) as e:
                last_err = e
                if attempt < 2 and self.requests_made < self.max_requests:
                    self.sleep(1.5 * (2 ** attempt))
                    continue
                raise FetchError(f"Network error: {e}") from e
            except json.JSONDecodeError as e:
                raise FetchError("Malformed JSON") from e
        raise FetchError(f"Failed after bounded retry: {last_err}")


def fetch_live_verified_bundle(live_base_url, timeout=12, max_bytes=2_000_000):
    """Fetch currently published manifest.json and verify SHA-256 digests of live earnerer/network/history JSONs.
    Used for cross-run daily API quota idempotency and continuity without trusting unverified or seed files.
    """
    base = validate_https_url(live_base_url)
    if not base:
        return {"verified": False, "reason": "Invalid live_base_url"}
    base = base.rstrip("/")
    opener = urllib.request.build_opener(_NoRedirectHandler())

    def _get_bytes(rel):
        req = urllib.request.Request(f"{base}/{rel.lstrip('/')}", headers={"User-Agent": UA, "Accept": "application/json"})
        with opener.open(req, timeout=timeout) as r:
            raw = r.read(max_bytes + 1)
            if len(raw) > max_bytes:
                raise FetchError(f"Live file too large: {rel}")
            return raw

    try:
        m_raw = _get_bytes("manifest.json")
        manifest = json.loads(m_raw)
        files = manifest.get("files")
        if not isinstance(files, list) or not files:
            return {"verified": False, "reason": "Live manifest missing files list"}
        canonical = json.dumps(sorted(files, key=lambda x: x["path"]), sort_keys=True, separators=(",", ":")).encode("utf-8")
        if hashlib.sha256(canonical).hexdigest() != manifest.get("manifestHash"):
            return {"verified": False, "reason": "Live manifestHash integrity check failed"}
        sha_map = {f["path"]: f["sha256"] for f in files if isinstance(f, dict) and f.get("path") and f.get("sha256")}

        docs = {}
        for key, rel in (("earnerer", "data/earnerer.json"), ("network", "data/network.json"), ("history", "data/history.json")):
            expected = sha_map.get(rel)
            if not expected:
                return {"verified": False, "reason": f"Live manifest missing {rel}"}
            raw = _get_bytes(rel)
            actual = hashlib.sha256(raw).hexdigest()
            if actual != expected:
                return {"verified": False, "reason": f"Live SHA-256 mismatch for {rel}"}
            docs[key] = json.loads(raw)

        return {"verified": True, "manifest": manifest, **docs}
    except Exception as e:
        return {"verified": False, "reason": f"Live bootstrap unavailable: {e}"}


def sanitize_text(val, max_len=400):
    if val is None:
        return ""
    s = _WS.sub(" ", _CTRL.sub("", _TAG.sub(" ", str(val)))).strip()
    return s[:max_len]


def validate_https_url(url):
    if not isinstance(url, str):
        return None
    url = url.strip()
    try:
        p = urllib.parse.urlparse(url)
    except ValueError:
        return None
    if p.scheme != "https" or not p.hostname or p.username or p.password:
        return None
    host = p.hostname.lower()
    if host == "localhost" or host.endswith(".local") or host.endswith(".internal"):
        return None
    try:
        ip = ipaddress.ip_address(host)
        if ip.is_private or ip.is_loopback or ip.is_link_local:
            return None
    except ValueError:
        pass
    return url


def parse_utc_iso(val):
    if val is None or val == "":
        return None
    try:
        if isinstance(val, (int, float)) or re.fullmatch(r"\d+(\.\d+)?", str(val)):
            n = float(val)
            if n > 1e11:
                n /= 1000.0
            if n <= 0:
                return None
            d = datetime.datetime.fromtimestamp(n, datetime.timezone.utc)
        else:
            s = str(val).strip().replace("Z", "+00:00")
            if re.fullmatch(r"\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}", s):
                s = s.replace(" ", "T") + "+00:00"
            d = datetime.datetime.fromisoformat(s)
            if d.tzinfo is None:
                d = d.replace(tzinfo=datetime.timezone.utc)
            d = d.astimezone(datetime.timezone.utc)
        return d.strftime("%Y-%m-%dT%H:%M:%SZ")
    except (ValueError, OverflowError, OSError):
        return None


def now_iso():
    return datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def to_nonneg_float(v):
    try:
        if v is None or v == "" or isinstance(v, bool):
            return None
        f = float(v)
        return f if f == f and abs(f) != float("inf") and f >= 0 else None
    except (TypeError, ValueError):
        return None
