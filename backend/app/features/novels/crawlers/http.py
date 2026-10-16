import json
import time
import urllib.error
from typing import Any

from app.features.novels.crawlers.models import SourceError
from app.shared.downloads import open_url

USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/126.0 Safari/537.36"
)
RETRY_STATUSES = frozenset({429, 500, 502, 503, 504})
MAX_ATTEMPTS = 3
RETRY_DELAY_SECONDS = 1.5
TIMEOUT_SECONDS = 30


def fetch_bytes(url: str, headers: dict[str, str] | None = None) -> bytes:
    for attempt in range(1, MAX_ATTEMPTS + 1):
        try:
            with open_url(url, {"User-Agent": USER_AGENT, **(headers or {})}, TIMEOUT_SECONDS) as r:
                return r.read()
        except urllib.error.HTTPError as error:
            if error.code not in RETRY_STATUSES or attempt == MAX_ATTEMPTS:
                raise SourceError(f"{url} returned HTTP {error.code}", error.code) from error
        except (urllib.error.URLError, TimeoutError, ConnectionError) as error:
            if attempt == MAX_ATTEMPTS:
                raise SourceError(f"Fetching {url} failed: {error}") from error
        time.sleep(RETRY_DELAY_SECONDS * attempt)
    raise SourceError(f"Fetching {url} failed")


def fetch_json(url: str, headers: dict[str, str] | None = None) -> Any:
    body = fetch_bytes(url, {"Accept": "application/json", **(headers or {})})
    try:
        return json.loads(body)
    except ValueError as error:
        raise SourceError(f"{url} did not answer with JSON") from error
