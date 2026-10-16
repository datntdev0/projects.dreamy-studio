from dataclasses import dataclass


@dataclass(frozen=True)
class NovelInfo:
    slug: str
    title: str
    original_title: str
    author: str
    description: str
    genres: tuple[str, ...]
    status: str
    lang: str
    source_url: str
    cover_urls: tuple[str, ...]
    name: str = ""


@dataclass(frozen=True)
class ChapterRef:
    number: int
    title: str
    ref: str = ""


@dataclass(frozen=True)
class ChapterText:
    number: int
    title: str
    lines: tuple[str, ...]


@dataclass(frozen=True)
class Cover:
    data: bytes
    extension: str


class SourceError(Exception):
    def __init__(self, message: str, status: int = 0) -> None:
        super().__init__(message)
        self.status = status


class BrowserUnavailable(SourceError):
    pass


class UnsupportedSource(ValueError):
    pass
