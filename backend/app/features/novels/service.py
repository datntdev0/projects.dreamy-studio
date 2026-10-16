import logging
import threading
import uuid
from pathlib import Path

from app.features.novels.crawlers import Crawler, build_crawlers, find_crawler
from app.features.novels.crawlers.browser import BrowserHost
from app.features.novels.crawlers.models import BrowserUnavailable, SourceError, UnsupportedSource
from app.features.novels.epub import EXTENSION
from app.features.novels.jobs import ScrapeJob
from app.features.novels.properties import validate_properties
from app.features.novels.runner import ScrapeRunner
from app.features.novels.schemas import InspectResponse, ScrapeResponse
from app.features.novels.selection import parse_range
from app.shared.config import Settings
from app.shared.downloads import remove_tree
from app.shared.errors import BackendError

NOT_FOUND_STATUSES = frozenset({400, 404, 410})

logger = logging.getLogger("novels")


def resolve_source(source_url: str, crawlers: tuple[Crawler, ...]) -> tuple[Crawler, str]:
    try:
        crawler = find_crawler(source_url, crawlers)
        return crawler, crawler.slug_of(source_url)
    except UnsupportedSource as error:
        raise BackendError(400, "NOVEL_SOURCE_UNSUPPORTED", str(error)) from error
    except ValueError as error:
        raise BackendError(400, "NOVEL_SOURCE_INVALID", str(error)) from error


def source_failure(error: SourceError) -> BackendError:
    if isinstance(error, BrowserUnavailable):
        return BackendError(503, "NOVEL_BROWSER_UNAVAILABLE", str(error))
    if error.status in NOT_FOUND_STATUSES:
        return BackendError(404, "NOVEL_NOT_FOUND", "The source has no such novel")
    return BackendError(502, "NOVEL_SOURCE_FAILED", str(error))


def validate_range(expression: str) -> None:
    try:
        parse_range(expression, set())
    except ValueError as error:
        raise BackendError(400, "NOVEL_RANGE_INVALID", str(error)) from error


def clean_properties(properties: dict[str, str]) -> dict[str, str]:
    try:
        return validate_properties(properties)
    except ValueError as error:
        raise BackendError(400, "NOVEL_PROPERTY_INVALID", str(error)) from error


class NovelService:
    def __init__(self, settings: Settings) -> None:
        self.scrapes_dir = settings.scrapes_dir
        self.browser = BrowserHost(settings.browser_profile_dir)
        self.crawlers = build_crawlers(self.browser)
        self.jobs: dict[str, ScrapeJob] = {}
        self.lock = threading.Lock()

    def close(self) -> None:
        with self.lock:
            jobs = list(self.jobs.values())
        for job in jobs:
            job.cancelled.set()
        for job in jobs:
            if job.thread is not None:
                job.thread.join(timeout=5)
        self.browser.close()

    def inspect(self, source_url: str) -> InspectResponse:
        crawler, slug = resolve_source(source_url, self.crawlers)
        try:
            info = crawler.novel(slug)
            chapters = crawler.chapters(slug)
        except SourceError as error:
            raise source_failure(error) from error
        return InspectResponse.of(crawler.name, info, chapters)

    def is_scraping(self, crawler: Crawler, slug: str) -> bool:
        return any(
            job.running and job.crawler is crawler and job.slug == slug
            for job in self.jobs.values()
        )

    def job(self, scrape_id: str) -> ScrapeJob:
        with self.lock:
            found = self.jobs.get(scrape_id)
        if found is None:
            raise BackendError(404, "SCRAPE_NOT_FOUND", f"Scrape '{scrape_id}' was not found")
        return found

    def package_path(self, job: ScrapeJob) -> Path:
        return self.scrapes_dir / job.id / f"{job.slug}.{EXTENSION}"

    def scrape_list(self) -> list[ScrapeResponse]:
        with self.lock:
            jobs = sorted(self.jobs.values(), key=lambda job: job.created_at, reverse=True)
        return [ScrapeResponse.of(job) for job in jobs]

    def scrape_view(self, scrape_id: str) -> ScrapeResponse:
        return ScrapeResponse.of(self.job(scrape_id))

    def scrape_package(self, scrape_id: str) -> Path:
        job = self.job(scrape_id)
        package = job.snapshot().package
        if not package or not Path(package).is_file():
            raise BackendError(409, "SCRAPE_NOT_READY", "The scrape has no package yet")
        return Path(package)

    def start_scrape(
        self, source_url: str, expression: str, workers: int, properties: dict[str, str]
    ) -> ScrapeResponse:
        crawler, slug = resolve_source(source_url, self.crawlers)
        validate_range(expression)
        properties = clean_properties(properties)
        with self.lock:
            if self.is_scraping(crawler, slug):
                raise BackendError(409, "SCRAPE_BUSY", f"'{slug}' is already being scraped")
            job = ScrapeJob(
                uuid.uuid4().hex[:12], crawler, slug, source_url, expression, workers, properties
            )
            runner = ScrapeRunner(job, self.package_path(job))
            job.thread = threading.Thread(target=runner.run, name=f"scrape-{job.id}", daemon=True)
            self.jobs[job.id] = job
            job.thread.start()
        return ScrapeResponse.of(job)

    def cancel_scrape(self, scrape_id: str) -> ScrapeResponse:
        job = self.job(scrape_id)
        job.cancelled.set()
        return ScrapeResponse.of(job)

    def remove_scrape(self, scrape_id: str) -> None:
        job = self.job(scrape_id)
        if job.running:
            raise BackendError(409, "SCRAPE_BUSY", "Cancel the scrape before removing it")
        with self.lock:
            self.jobs.pop(scrape_id, None)
        remove_tree(self.scrapes_dir / job.id)
