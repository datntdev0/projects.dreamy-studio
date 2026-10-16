import asyncio
import logging
import threading
from pathlib import Path
from typing import Any

from app.features.novels.crawlers.models import BrowserUnavailable, SourceError

TABS = 4
TIMEOUT_SECONDS = 120
CLOSE_TIMEOUT_SECONDS = 15
PROFILE_LOCKS = ("SingletonLock", "SingletonCookie", "SingletonSocket")
HIDDEN_WINDOW_FLAGS = ["--window-position=-32000,-32000"]
MISSING_MESSAGE = (
    "Browser scraping needs the 'scrapling' package. "
    'Run: pip install "scrapling[fetchers]==0.4.14" && scrapling install'
)

logger = logging.getLogger("novels")


def clear_profile_locks(profile: Path) -> None:
    for name in PROFILE_LOCKS:
        lock = profile / name
        try:
            if lock.is_symlink() or lock.exists():
                lock.unlink()
        except OSError:
            logger.warning("Could not remove stale profile lock %s", lock)


def load_session_class() -> Any:
    try:
        from scrapling.fetchers import AsyncStealthySession
    except ImportError as error:
        raise BrowserUnavailable(MISSING_MESSAGE) from error
    return AsyncStealthySession


class BrowserHost:
    def __init__(self, profile_dir: Path, tabs: int = TABS) -> None:
        self.profile_dir = profile_dir
        self.tabs = tabs
        self.guard = threading.Lock()
        self.loop: asyncio.AbstractEventLoop | None = None
        self.thread: threading.Thread | None = None
        self.session: Any = None
        self.session_lock = asyncio.Lock()
        self.slots = asyncio.Semaphore(tabs)

    def fetch(self, url: str) -> Any:
        future = asyncio.run_coroutine_threadsafe(self.fetch_async(url), self.ensure_loop())
        try:
            return future.result(timeout=TIMEOUT_SECONDS * 3)
        except SourceError:
            raise
        except Exception as error:
            raise SourceError(f"Fetching {url} failed: {error}") from error

    def close(self) -> None:
        with self.guard:
            loop, thread, self.loop, self.thread = self.loop, self.thread, None, None
        if loop is None or thread is None:
            return
        try:
            asyncio.run_coroutine_threadsafe(self.drop_session(), loop).result(
                CLOSE_TIMEOUT_SECONDS
            )
        except Exception:
            logger.warning("Browser did not close cleanly", exc_info=True)
        loop.call_soon_threadsafe(loop.stop)
        thread.join(CLOSE_TIMEOUT_SECONDS)

    def ensure_loop(self) -> asyncio.AbstractEventLoop:
        with self.guard:
            if self.loop is None:
                loop = asyncio.new_event_loop()
                thread = threading.Thread(
                    target=loop.run_forever, name="novel-browser", daemon=True
                )
                thread.start()
                self.loop, self.thread = loop, thread
            return self.loop

    async def fetch_async(self, url: str) -> Any:
        async with self.slots:
            for attempt in (1, 2):
                session = await self.ensure_session()
                try:
                    return await session.fetch(
                        url, solve_cloudflare=True, timeout=TIMEOUT_SECONDS * 1000
                    )
                except Exception:
                    logger.warning("Browser fetch of %s failed (attempt %d)", url, attempt)
                    await self.drop_session()
                    if attempt == 2:
                        raise
        raise SourceError(f"Fetching {url} failed")

    async def ensure_session(self) -> Any:
        async with self.session_lock:
            if self.session is None:
                session_class = load_session_class()
                self.profile_dir.mkdir(parents=True, exist_ok=True)
                clear_profile_locks(self.profile_dir)
                logger.info("Starting browser (tabs=%d, profile=%s)", self.tabs, self.profile_dir)
                session = session_class(
                    headless=False,
                    solve_cloudflare=True,
                    timeout=TIMEOUT_SECONDS * 1000,
                    max_pages=self.tabs,
                    user_data_dir=str(self.profile_dir),
                    extra_flags=HIDDEN_WINDOW_FLAGS,
                )
                await session.start()
                self.session = session
            return self.session

    async def drop_session(self) -> None:
        async with self.session_lock:
            session, self.session = self.session, None
        if session is not None:
            try:
                await session.close()
            except Exception:
                logger.warning("Browser session did not close cleanly", exc_info=True)
