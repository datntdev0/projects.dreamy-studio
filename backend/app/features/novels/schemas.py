from pydantic import Field

from app.features.novels.crawlers.models import ChapterRef, NovelInfo
from app.features.novels.jobs import ScrapeJob, ScrapeState
from app.shared.schemas import CamelModel

DEFAULT_WORKERS = 4
MAX_WORKERS = 8


class InspectRequest(CamelModel):
    source_url: str


class ScrapeRequest(CamelModel):
    source_url: str
    chapters: str = "all"
    workers: int = Field(default=DEFAULT_WORKERS, ge=1, le=MAX_WORKERS)
    properties: dict[str, str] = Field(default_factory=dict)


class ChapterRefResponse(CamelModel):
    number: int
    title: str

    @classmethod
    def of(cls, chapter: ChapterRef) -> "ChapterRefResponse":
        return cls(number=chapter.number, title=chapter.title)


class InspectResponse(CamelModel):
    source: str
    slug: str
    source_url: str
    title: str
    original_title: str
    author: str
    description: str
    genres: list[str]
    status: str
    lang: str
    cover_url: str
    chapters: list[ChapterRefResponse]

    @classmethod
    def of(cls, source: str, info: NovelInfo, chapters: list[ChapterRef]) -> "InspectResponse":
        return cls(
            source=source,
            slug=info.slug,
            source_url=info.source_url,
            title=info.title,
            original_title=info.original_title,
            author=info.author,
            description=info.description,
            genres=list(info.genres),
            status=info.status,
            lang=info.lang,
            cover_url=info.cover_urls[0] if info.cover_urls else "",
            chapters=[ChapterRefResponse.of(chapter) for chapter in chapters],
        )


class ScrapeResponse(CamelModel):
    id: str
    state: ScrapeState
    source_url: str
    chapters: str
    properties: dict[str, str]
    title: str
    total_chapters: int
    done_chapters: int
    failed_chapters: list[int]
    error: str
    package_path: str
    created_at: str

    @classmethod
    def of(cls, job: ScrapeJob) -> "ScrapeResponse":
        status = job.snapshot()
        return cls(
            id=job.id,
            state=status.state,
            source_url=job.source_url,
            chapters=job.expression,
            properties=job.properties,
            title=status.title,
            total_chapters=status.total,
            done_chapters=status.done,
            failed_chapters=list(status.failed),
            error=status.error,
            package_path=status.package,
            created_at=job.created_at,
        )
