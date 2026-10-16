import threading
from dataclasses import dataclass
from typing import Literal

from app.features.novels.crawlers import Crawler
from app.shared.downloads import utc_now

ScrapeState = Literal["running", "completed", "failed", "cancelled"]


class ScrapeCancelled(Exception):
    pass


@dataclass(frozen=True)
class ScrapeStatus:
    state: ScrapeState
    title: str
    total: int
    done: int
    failed: tuple[int, ...]
    error: str
    package: str


class ScrapeJob:
    def __init__(
        self,
        job_id: str,
        crawler: Crawler,
        slug: str,
        source_url: str,
        expression: str,
        workers: int,
        properties: dict[str, str],
    ) -> None:
        self.id = job_id
        self.crawler = crawler
        self.slug = slug
        self.source_url = source_url
        self.expression = expression
        self.workers = workers
        self.properties = properties
        self.created_at = utc_now()
        self.cancelled = threading.Event()
        self.thread: threading.Thread | None = None
        self.lock = threading.Lock()
        self.state: ScrapeState = "running"
        self.title = ""
        self.total = 0
        self.done = 0
        self.failed: list[int] = []
        self.error = ""
        self.package = ""

    @property
    def running(self) -> bool:
        with self.lock:
            return self.state == "running"

    def abort(self, error: str) -> None:
        with self.lock:
            self.state = "failed"
            self.error = error

    def advance(self) -> None:
        with self.lock:
            self.done += 1

    def begin(self, title: str, total: int) -> None:
        with self.lock:
            self.title = title
            self.total = total

    def check_cancelled(self) -> None:
        if self.cancelled.is_set():
            raise ScrapeCancelled

    def finish(self, package: str) -> None:
        with self.lock:
            self.state = "completed"
            self.package = package

    def mark_cancelled(self) -> None:
        with self.lock:
            self.state = "cancelled"

    def record_failure(self, number: int) -> None:
        with self.lock:
            self.failed.append(number)
            self.done += 1

    def snapshot(self) -> ScrapeStatus:
        with self.lock:
            return ScrapeStatus(
                self.state,
                self.title,
                self.total,
                self.done,
                tuple(sorted(self.failed)),
                self.error,
                self.package,
            )
