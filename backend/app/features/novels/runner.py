import logging
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

from app.features.novels.crawlers.models import ChapterRef, ChapterText, SourceError
from app.features.novels.epub import MAX_CHAPTERS, write_package
from app.features.novels.jobs import ScrapeCancelled, ScrapeJob
from app.features.novels.properties import apply_properties
from app.features.novels.selection import parse_range
from app.shared.downloads import describe_error

logger = logging.getLogger("novels")


class ScrapeRunner:
    def __init__(self, job: ScrapeJob, package_path: Path) -> None:
        self.job = job
        self.package_path = package_path

    def run(self) -> None:
        logger.info("Scrape %s of %s started", self.job.id, self.job.source_url)
        try:
            self.execute()
        except ScrapeCancelled:
            logger.info("Scrape %s cancelled", self.job.id)
            self.job.mark_cancelled()
        except Exception as error:
            logger.error("Scrape %s failed", self.job.id, exc_info=error)
            self.job.abort(describe_error(error))

    def execute(self) -> None:
        crawler, slug = self.job.crawler, self.job.slug
        info = apply_properties(crawler.novel(slug), self.job.properties)
        listed = crawler.chapters(slug)
        selected = self.select(listed)
        self.job.begin(info.title, len(selected))
        texts = self.download(selected)
        if not texts:
            raise SourceError("No chapter could be downloaded")
        self.job.check_cancelled()
        cover = crawler.cover(info)
        write_package(self.package_path, info, texts, cover, self.job.properties)
        self.job.check_cancelled()
        self.job.finish(str(self.package_path))
        logger.info("Scrape %s completed with %d chapters", self.job.id, len(texts))

    def select(self, listed: list[ChapterRef]) -> list[ChapterRef]:
        wanted = parse_range(self.job.expression, {ref.number for ref in listed})
        selected = [ref for ref in listed if ref.number in wanted]
        if not selected:
            raise ValueError("The range selects no chapter the source lists")
        if len(selected) > MAX_CHAPTERS:
            raise ValueError(f"A package holds at most {MAX_CHAPTERS} chapters")
        return selected

    def download(self, selected: list[ChapterRef]) -> list[ChapterText]:
        texts: dict[int, ChapterText] = {}
        workers = min(self.job.workers, len(selected))
        with ThreadPoolExecutor(max_workers=workers, thread_name_prefix="novel-scrape") as pool:
            futures = [pool.submit(self.fetch_chapter, ref) for ref in selected]
            for future in as_completed(futures):
                text = future.result()
                if text is not None:
                    texts[text.number] = text
                if self.job.cancelled.is_set():
                    pool.shutdown(wait=False, cancel_futures=True)
                    raise ScrapeCancelled
        return [texts[number] for number in sorted(texts)]

    def fetch_chapter(self, ref: ChapterRef) -> ChapterText | None:
        if self.job.cancelled.is_set():
            return None
        try:
            text = self.job.crawler.chapter(self.job.slug, ref.number)
        except SourceError as error:
            logger.warning("Chapter %d of %s failed: %s", ref.number, self.job.slug, error)
            self.job.record_failure(ref.number)
            return None
        self.job.advance()
        return text
