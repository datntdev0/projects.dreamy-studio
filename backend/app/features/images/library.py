import json
import logging
import re
import threading
import uuid
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any

from app.features.images.sources import DownloadPlan
from app.shared.downloads import (
    DownloadCancelled,
    describe_error,
    directory_size,
    remove_tree,
    utc_now,
)
from app.shared.errors import BackendError

ENTRY_FILE = "entry.json"
FILES_DIR = "files"
INTERRUPTED = "Download interrupted"

logger = logging.getLogger("images.library")


@dataclass
class ModelEntry:
    id: str
    name: str
    source: str
    ref: str
    kind: str
    base: str
    state: str
    total_bytes: int
    created_at: str
    received_bytes: int = 0
    error: str = ""
    files: list[str] = field(default_factory=list)
    info: dict[str, Any] = field(default_factory=dict)


@dataclass
class ActiveDownload:
    cancelled: threading.Event
    thread: threading.Thread


def slugify(text: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")
    return slug[:40] or "model"


class ImageLibrary:
    def __init__(self, root: Path) -> None:
        self.root = root
        self.lock = threading.Lock()
        self.entries: dict[str, ModelEntry] = {}
        self.downloads: dict[str, ActiveDownload] = {}
        self.load()

    def load(self) -> None:
        if not self.root.is_dir():
            return
        for path in sorted(self.root.glob(f"*/{ENTRY_FILE}")):
            try:
                entry = ModelEntry(**json.loads(path.read_text(encoding="utf-8")))
            except (OSError, ValueError, TypeError):
                continue
            if entry.state == "downloading":
                entry.state = "error"
                entry.error = INTERRUPTED
            self.entries[entry.id] = entry

    def directory(self, entry_id: str) -> Path:
        return self.root / entry_id

    def files_dir(self, entry_id: str) -> Path:
        return self.directory(entry_id) / FILES_DIR

    def save(self, entry: ModelEntry) -> None:
        directory = self.directory(entry.id)
        directory.mkdir(parents=True, exist_ok=True)
        partial = directory / f"{ENTRY_FILE}.part"
        partial.write_text(json.dumps(asdict(entry), indent=2), encoding="utf-8")
        partial.replace(directory / ENTRY_FILE)

    def snapshot(self, entry: ModelEntry) -> ModelEntry:
        if entry.state != "downloading":
            return entry
        received = min(directory_size(self.files_dir(entry.id)), entry.total_bytes or 2**62)
        return ModelEntry(**{**asdict(entry), "received_bytes": received})

    def listing(self) -> list[ModelEntry]:
        with self.lock:
            entries = sorted(self.entries.values(), key=lambda item: item.created_at, reverse=True)
            return [self.snapshot(entry) for entry in entries]

    def get(self, entry_id: str) -> ModelEntry:
        with self.lock:
            entry = self.entries.get(entry_id)
            if entry is None:
                raise BackendError(404, "IMAGE_MODEL_NOT_FOUND", f"Unknown model {entry_id}")
            return self.snapshot(entry)

    def ready(self, entry_id: str, kinds: tuple[str, ...]) -> ModelEntry:
        entry = self.get(entry_id)
        if entry.state != "ready":
            raise BackendError(409, "IMAGE_MODEL_NOT_READY", f"{entry.name} is {entry.state}")
        if entry.kind not in kinds:
            raise BackendError(400, "IMAGE_MODEL_KIND", f"{entry.name} is a {entry.kind} model")
        return entry

    def start(self, plan: DownloadPlan, source: str, ref: str, name: str | None, base: str):
        entry = ModelEntry(
            id=f"{slugify(name or plan.name)}-{uuid.uuid4().hex[:6]}",
            name=name or plan.name,
            source=source,
            ref=ref,
            kind=plan.kind,
            base=plan.base if base == "auto" else base,
            state="downloading",
            total_bytes=plan.total_bytes,
            created_at=utc_now(),
            info=plan.info,
        )
        cancelled = threading.Event()
        thread = threading.Thread(
            target=self.run,
            args=(entry, plan, cancelled),
            name=f"image-download-{entry.id}",
            daemon=True,
        )
        with self.lock:
            self.entries[entry.id] = entry
            self.downloads[entry.id] = ActiveDownload(cancelled, thread)
            self.save(entry)
        thread.start()
        return self.get(entry.id)

    def run(self, entry: ModelEntry, plan: DownloadPlan, cancelled: threading.Event) -> None:
        target = self.files_dir(entry.id)
        target.mkdir(parents=True, exist_ok=True)
        logger.info("Image model download %s started", entry.id)
        try:
            files = plan.fetcher.fetch(target, cancelled)
            self.finish(entry, "ready", "", files, directory_size(target))
            logger.info("Image model download %s completed", entry.id)
        except DownloadCancelled:
            logger.info("Image model download %s cancelled", entry.id)
        except Exception as error:
            logger.error("Image model download %s failed", entry.id, exc_info=error)
            self.finish(entry, "error", describe_error(error), [], directory_size(target))

    def finish(self, entry: ModelEntry, state: str, error: str, files: list[str], size: int):
        with self.lock:
            self.downloads.pop(entry.id, None)
            if entry.id not in self.entries:
                return
            entry.state = state
            entry.error = error
            entry.files = files
            entry.received_bytes = size
            if state == "ready":
                entry.total_bytes = size
            self.save(entry)

    def remove(self, entry_id: str) -> ModelEntry:
        entry = self.get(entry_id)
        with self.lock:
            active = self.downloads.pop(entry_id, None)
            self.entries.pop(entry_id, None)
        if active is not None:
            active.cancelled.set()
            active.thread.join(timeout=30)
        remove_tree(self.directory(entry_id))
        return entry
