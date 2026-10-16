from typing import Protocol
from urllib.parse import urlparse

from app.features.novels.crawlers.lohi2 import Lohi2Crawler
from app.features.novels.crawlers.models import (
    ChapterRef,
    ChapterText,
    Cover,
    NovelInfo,
    UnsupportedSource,
)
from app.features.novels.crawlers.text import absolute_url


class Crawler(Protocol):
    name: str
    hosts: frozenset[str]

    def slug_of(self, source: str) -> str: ...

    def novel(self, slug: str) -> NovelInfo: ...

    def chapters(self, slug: str) -> list[ChapterRef]: ...

    def chapter(self, slug: str, number: int) -> ChapterText: ...

    def cover(self, info: NovelInfo) -> Cover | None: ...


CRAWLERS: tuple[Crawler, ...] = (Lohi2Crawler(),)


def find_crawler(source: str) -> Crawler:
    host = (urlparse(absolute_url(source)).hostname or "").lower()
    for crawler in CRAWLERS:
        if host in crawler.hosts:
            return crawler
    known = ", ".join(sorted(host for crawler in CRAWLERS for host in crawler.hosts))
    raise UnsupportedSource(f"No crawler handles {source!r}. Supported hosts: {known}")
