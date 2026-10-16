import logging
import re
from typing import Any
from urllib.parse import urljoin, urlparse

from app.features.novels.crawlers.browser import BrowserHost
from app.features.novels.crawlers.models import (
    ChapterRef,
    ChapterText,
    Cover,
    NovelInfo,
    SourceError,
    UnsupportedSource,
)
from app.features.novels.crawlers.text import absolute_url, image_extension, is_prose

BASE_URL = "https://www.novel543.com"
HOSTS = frozenset({"novel543.com", "www.novel543.com"})
LANGUAGE = "zh"
MAX_CHAPTER_PARTS = 10
INTRO_SELECTOR = ".intro"
META_FIELDS = {
    "og:novel:book_name": "title",
    "og:novel:author": "author",
    "og:novel:category": "category",
    "og:novel:status": "status",
    "og:image": "cover_url",
    "og:description": "description",
}
BOOK_ID = re.compile(r"^[A-Za-z0-9_-]+$")
PART_MARKER = re.compile(r"[（(]\s*\d+\s*/\s*\d+\s*[）)]$")

logger = logging.getLogger("novels")


def book_id_of(source: str) -> str:
    if not (source or "").strip():
        raise ValueError("A source URL is required")
    parsed = urlparse(absolute_url(source))
    if parsed.netloc.lower() not in HOSTS:
        raise UnsupportedSource(f"{parsed.netloc} is not a novel543 address")
    parts = [part for part in parsed.path.split("/") if part]
    book_id = parts[0] if parts else ""
    if not BOOK_ID.match(book_id):
        raise ValueError(f"Cannot work out a book id from {source!r}")
    return book_id


def chapter_url(source: str) -> str:
    absolute = urljoin(BASE_URL, source.strip())
    if urlparse(absolute).netloc.lower() not in HOSTS:
        raise UnsupportedSource(f"{source!r} is not a novel543 address")
    return absolute


def text_of(node: Any) -> str:
    return node.get_all_text(strip=True)


def read_meta(page: Any) -> dict[str, str]:
    found: dict[str, str] = {}
    for tag in page.css("meta"):
        key = tag.attrib.get("name") or tag.attrib.get("property")
        content = tag.attrib.get("content")
        if key and content and key.startswith("og:"):
            found[key.strip()] = content.strip()
    return found


def read_description(page: Any) -> str:
    nodes = page.css(INTRO_SELECTOR)
    if not nodes:
        return ""
    lines = (line.strip() for line in text_of(nodes[0]).splitlines())
    return "\n".join(line for line in lines if line)


def novel_info(page: Any, book_id: str) -> NovelInfo:
    meta = read_meta(page)
    fields = {field: meta[key] for key, field in META_FIELDS.items() if meta.get(key)}
    heading = page.css("h1")
    title = fields.get("title") or (text_of(heading[0]) if heading else "") or book_id
    book_url = f"{BASE_URL}/{book_id}"
    cover = urljoin(book_url, fields["cover_url"]) if fields.get("cover_url") else ""
    return NovelInfo(
        slug=book_id,
        title=title,
        original_title="",
        author=fields.get("author", ""),
        description=read_description(page) or fields.get("description", ""),
        genres=(fields["category"],) if fields.get("category") else (),
        status=fields.get("status", ""),
        lang=LANGUAGE,
        source_url=book_url,
        cover_urls=(cover,) if cover else (),
    )


def chapter_refs(page: Any, book_id: str) -> list[ChapterRef]:
    chapter_href = re.compile(rf"^/{re.escape(book_id)}/[^/]+\.html$")
    lists = page.css("ul.all") or page.css("ul")
    best: list[Any] = []
    for ul in lists:
        links = [a for a in ul.css("a") if chapter_href.match(a.attrib.get("href", ""))]
        if len(links) > len(best):
            best = links
    refs: list[ChapterRef] = []
    seen: set[str] = set()
    for link in best:
        href = link.attrib.get("href", "")
        title = text_of(link)
        if title and href not in seen:
            seen.add(href)
            refs.append(ChapterRef(len(refs) + 1, title, urljoin(BASE_URL, href)))
    return refs


def heading_key(text: str) -> str:
    collapsed = re.sub(r"\s+", " ", text).strip()
    return PART_MARKER.sub("", collapsed).strip()


def content_lines(page: Any) -> list[str]:
    heading = page.css("h1")
    repeated = heading_key(text_of(heading[0])) if heading else ""
    lines = []
    for node in page.css("div.content > p"):
        if node.css("a"):
            continue
        text = text_of(node).strip()
        if is_prose(text) and not (repeated and heading_key(text) == repeated):
            lines.append(text)
    return lines


def stem_and_part(url: str) -> tuple[str, int]:
    name = url.rsplit("/", 1)[-1].removesuffix(".html")
    parts = name.split("_")
    if len(parts) >= 3 and parts[-1].isdigit():
        return "_".join(parts[:-1]), int(parts[-1])
    return name, 1


def next_part_url(page: Any, url: str) -> str | None:
    stem, part = stem_and_part(url)
    wanted = urljoin(url, f"{stem}_{part + 1}.html")
    for link in page.css("a"):
        href = link.attrib.get("href")
        if href and urljoin(url, href) == wanted:
            return wanted
    return None


class Novel543Crawler:
    name = "novel543"
    hosts = HOSTS

    def __init__(self, browser: BrowserHost) -> None:
        self.browser = browser

    def slug_of(self, source: str) -> str:
        return book_id_of(source)

    def novel(self, slug: str) -> NovelInfo:
        return novel_info(self.page(f"{BASE_URL}/{slug}"), slug)

    def chapters(self, slug: str) -> list[ChapterRef]:
        return chapter_refs(self.page(f"{BASE_URL}/{slug}/dir"), slug)

    def chapter(self, slug: str, ref: ChapterRef) -> ChapterText:
        url = chapter_url(ref.ref)
        lines: list[str] = []
        for _ in range(MAX_CHAPTER_PARTS):
            page = self.page(url)
            lines.extend(content_lines(page))
            url = next_part_url(page, url) or ""
            if not url:
                break
        else:
            logger.warning("%s has more than %d parts", ref.ref, MAX_CHAPTER_PARTS)
        if not lines:
            raise SourceError(f"Chapter {ref.number} has no text")
        return ChapterText(ref.number, ref.title, tuple(lines))

    def cover(self, info: NovelInfo) -> Cover | None:
        for url in info.cover_urls:
            try:
                body = self.page(url).body
            except SourceError as error:
                logger.warning("Cover %s could not be fetched: %s", url, error)
                continue
            data = body if isinstance(body, bytes) else bytes(body or b"")
            extension = image_extension(data)
            if extension:
                return Cover(data, extension)
        return None

    def page(self, url: str) -> Any:
        response = self.browser.fetch(url)
        if response.status == 404:
            raise SourceError(f"{url} does not exist", 404)
        if response.status != 200:
            raise SourceError(f"{url} returned HTTP {response.status}", response.status)
        return response
