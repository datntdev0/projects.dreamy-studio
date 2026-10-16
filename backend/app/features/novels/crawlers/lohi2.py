import base64
import binascii
import logging
import re
from typing import Any
from urllib.parse import urlparse

from app.features.novels.crawlers.http import fetch_bytes, fetch_json
from app.features.novels.crawlers.models import (
    ChapterRef,
    ChapterText,
    Cover,
    NovelInfo,
    SourceError,
    UnsupportedSource,
)
from app.features.novels.crawlers.text import absolute_url, clean_lines, image_extension

SITE_URL = "https://lohi2.com"
API_URL = "https://api.lohi2.com/novel"
HOSTS = frozenset({"lohi2.com", "www.lohi2.com"})
LANGUAGE = "vi"
HEADERS = {"Origin": SITE_URL, "Referer": f"{SITE_URL}/"}
SLUG = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
CDN_IMAGE = re.compile(r"^https?://image\.lohi2\.com/i/w\d+/(?P<encoded>[A-Za-z0-9_-]+)$")

logger = logging.getLogger("novels")


def slug_of(source: str) -> str:
    if not (source or "").strip():
        raise ValueError("A source URL is required")
    parsed = urlparse(absolute_url(source))
    if parsed.netloc.lower() not in HOSTS:
        raise UnsupportedSource(f"{parsed.netloc} is not a lohi2 address")
    parts = [part for part in parsed.path.split("/") if part]
    slug = parts[1] if len(parts) >= 2 and parts[0] == "truyen" else ""
    if not SLUG.match(slug):
        raise ValueError(f"Cannot work out a book slug from {source!r}")
    return slug


def original_cover_url(cover_url: str) -> str | None:
    match = CDN_IMAGE.match(cover_url)
    if not match:
        return None
    encoded = match.group("encoded")
    try:
        decoded = base64.urlsafe_b64decode(encoded + "=" * (-len(encoded) % 4)).decode("utf-8")
    except (binascii.Error, UnicodeDecodeError):
        return None
    return decoded if urlparse(decoded).scheme in ("http", "https") else None


def cover_candidates(cover_url: str) -> tuple[str, ...]:
    if not cover_url:
        return ()
    original = original_cover_url(cover_url)
    return (original, cover_url) if original else (cover_url,)


def novel_info(slug: str, data: dict[str, Any]) -> NovelInfo:
    title = data.get("titleVi") or data.get("titleCn") or slug
    return NovelInfo(
        slug=slug,
        title=title,
        original_title=data.get("titleCn") or "",
        author=data.get("authorVi") or data.get("authorNameVi") or "",
        description=(data.get("synopsis") or "").strip(),
        genres=tuple(data.get("genres") or ()),
        status=data.get("completionStatus") or "",
        lang=LANGUAGE,
        source_url=f"{SITE_URL}/truyen/{slug}",
        cover_urls=cover_candidates(data.get("coverImageUrl") or ""),
    )


def chapter_refs(items: list[dict[str, Any]]) -> list[ChapterRef]:
    found: dict[int, ChapterRef] = {}
    for item in items:
        number = item.get("chapterNumber")
        if isinstance(number, int) and number not in found:
            title = (item.get("titleVi") or "").strip() or f"Chương {number}"
            found[number] = ChapterRef(number, title)
    return [found[number] for number in sorted(found)]


def chapter_text(number: int, answer: dict[str, Any]) -> ChapterText:
    chapter = answer.get("chapter") or {}
    title = (chapter.get("titleVi") or "").strip() or f"Chương {number}"
    text = chapter.get("contentEnhanced") or chapter.get("content") or ""
    lines = clean_lines(text, title)
    if not lines:
        reason = "is locked" if answer.get("vipLocked") else "has no text"
        raise SourceError(f"Chapter {number} {reason}", 403 if answer.get("vipLocked") else 0)
    return ChapterText(number, title, lines)


class Lohi2Crawler:
    name = "lohi2"
    hosts = HOSTS

    def slug_of(self, source: str) -> str:
        return slug_of(source)

    def novel(self, slug: str) -> NovelInfo:
        return novel_info(slug, fetch_json(f"{API_URL}/novels/{slug}", HEADERS))

    def chapters(self, slug: str) -> list[ChapterRef]:
        return chapter_refs(fetch_json(f"{API_URL}/novels/{slug}/chapters", HEADERS))

    def chapter(self, slug: str, ref: ChapterRef) -> ChapterText:
        url = f"{API_URL}/chapters/{slug}/{ref.number}"
        return chapter_text(ref.number, fetch_json(url, HEADERS))

    def cover(self, info: NovelInfo) -> Cover | None:
        for url in info.cover_urls:
            try:
                data = fetch_bytes(url, HEADERS)
            except SourceError as error:
                logger.warning("Cover %s could not be fetched: %s", url, error)
                continue
            extension = image_extension(data)
            if extension:
                return Cover(data, extension)
        return None
