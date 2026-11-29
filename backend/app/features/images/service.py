import json
import logging
import os
import random
import re
import threading
import time
import uuid
from collections import deque
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any

from app.features.images.engine import SCHEDULERS, GenerationCancelled, ImageEngine
from app.features.images.library import ImageLibrary, ModelEntry
from app.features.images.schemas import (
    BasePreset,
    GenerationRequest,
    GenerationResponse,
    ImageModelResponse,
    ImportModelRequest,
    OptionsResponse,
    RuntimeResponse,
)
from app.features.images.sources import plan_download
from app.shared.config import Settings
from app.shared.downloads import describe_error, utc_now
from app.shared.errors import BackendError

MAX_JOBS = 100
OUTPUT_NAME = re.compile(r"^[a-zA-Z0-9_-]+\.png$")
CIVITAI_TOKEN_ENV = "DREAMY_BACKEND_CIVITAI_TOKEN"
PRESETS = {
    "sd15": BasePreset(width=512, height=512, steps=25, guidance_scale=7.0, scheduler="dpmpp_2m"),
    "sd2": BasePreset(width=768, height=768, steps=25, guidance_scale=7.0, scheduler="dpmpp_2m"),
    "sdxl": BasePreset(width=1024, height=1024, steps=30, guidance_scale=6.0, scheduler="dpmpp_2m"),
    "sd3": BasePreset(width=1024, height=1024, steps=28, guidance_scale=5.0, scheduler="default"),
    "flux": BasePreset(width=1024, height=1024, steps=28, guidance_scale=3.5, scheduler="default"),
    "other": BasePreset(width=1024, height=1024, steps=30, guidance_scale=5.0, scheduler="default"),
}

logger = logging.getLogger("images.service")


@dataclass
class GenerationJob:
    id: str
    request: GenerationRequest
    created_at: str
    state: str = "queued"
    step: int = 0
    total_steps: int = 0
    images: list[str] = field(default_factory=list)
    seeds: list[int] = field(default_factory=list)
    ignored: list[str] = field(default_factory=list)
    error: str = ""
    started_at: str | None = None
    finished_at: str | None = None
    elapsed_seconds: float | None = None
    cancelled: threading.Event = field(default_factory=threading.Event)


def model_response(entry: ModelEntry) -> ImageModelResponse:
    return ImageModelResponse(**asdict(entry))


def job_response(job: GenerationJob) -> GenerationResponse:
    request = job.request.model_dump(by_alias=True, exclude={"init_image"})
    request["hasInitImage"] = bool(job.request.init_image)
    return GenerationResponse(
        id=job.id,
        state=job.state,
        step=job.step,
        total_steps=job.total_steps,
        images=job.images,
        seeds=job.seeds,
        ignored=job.ignored,
        error=job.error,
        created_at=job.created_at,
        started_at=job.started_at,
        finished_at=job.finished_at,
        elapsed_seconds=job.elapsed_seconds,
        request=request,
    )


def pick_seeds(seed: int, count: int) -> list[int]:
    first = random.randint(0, 2**32 - 1 - count) if seed < 0 else seed
    return [(first + index) % 2**32 for index in range(count)]


def png_parameters(job: GenerationJob, seed: int) -> Any:
    from PIL.PngImagePlugin import PngInfo

    info = PngInfo()
    parameters = job.request.model_dump(by_alias=True, exclude={"init_image"})
    info.add_text("parameters", json.dumps({**parameters, "seed": seed}))
    return info


class ImageService:
    def __init__(self, settings: Settings, device: str) -> None:
        self.library = ImageLibrary(settings.models_dir / "images")
        self.engine = ImageEngine(device, settings.models_dir / "images")
        self.outputs_dir = settings.data_dir / "outputs" / "images"
        self.civitai_token = os.environ.get(CIVITAI_TOKEN_ENV) or None
        self.gpu_lock = threading.Lock()
        self.lock = threading.Lock()
        self.wake = threading.Condition(self.lock)
        self.jobs: dict[str, GenerationJob] = {}
        self.queue: deque[str] = deque()
        self.closed = False
        self.worker = threading.Thread(target=self.work, name="image-generation", daemon=True)
        self.worker.start()

    def options(self) -> OptionsResponse:
        return OptionsResponse(
            schedulers=["default", *SCHEDULERS],
            bases=["auto", *PRESETS],
            kinds=["checkpoint", "diffusers", "lora", "vae"],
            dtypes=["float16", "bfloat16", "float32"],
            offloads=["none", "model", "sequential"],
            resize_modes=["crop", "stretch", "none"],
            presets=PRESETS,
        )

    def model_list(self) -> list[ImageModelResponse]:
        return [model_response(entry) for entry in self.library.listing()]

    def import_model(self, body: ImportModelRequest) -> ImageModelResponse:
        token = body.civitai_token or self.civitai_token
        plan = plan_download(body.source, body.ref, body.kind, body.hf_token or None, token)
        entry = self.library.start(plan, body.source, body.ref.strip(), body.name, body.base)
        return model_response(entry)

    def remove_model(self, model_id: str) -> ImageModelResponse:
        if self.engine.loaded is not None and model_id in self.engine.loaded.key:
            with self.gpu_lock:
                self.engine.unload()
        return model_response(self.library.remove(model_id))

    def runtime(self) -> RuntimeResponse:
        return RuntimeResponse(**self.engine.runtime())

    def unload(self) -> RuntimeResponse:
        with self.gpu_lock:
            self.engine.unload()
        return self.runtime()

    def submit(self, request: GenerationRequest) -> GenerationResponse:
        self.library.ready(request.model_id, ("checkpoint", "diffusers"))
        if request.pipeline.vae_id:
            self.library.ready(request.pipeline.vae_id, ("vae",))
        for lora in request.loras:
            self.library.ready(lora.model_id, ("lora",))
        if request.mode == "i2i" and not request.init_image:
            raise BackendError(400, "IMAGE_INIT_MISSING", "Image to image needs an init image")
        job = GenerationJob(id=uuid.uuid4().hex[:12], request=request, created_at=utc_now())
        with self.wake:
            self.jobs[job.id] = job
            self.queue.append(job.id)
            self.trim()
            self.wake.notify()
        return job_response(job)

    def trim(self) -> None:
        finished = [job for job in self.jobs.values() if job.state not in ("queued", "running")]
        for job in finished[: max(0, len(self.jobs) - MAX_JOBS)]:
            self.jobs.pop(job.id, None)

    def job(self, job_id: str) -> GenerationJob:
        job = self.jobs.get(job_id)
        if job is None:
            raise BackendError(404, "IMAGE_JOB_NOT_FOUND", f"Unknown generation {job_id}")
        return job

    def generation(self, job_id: str) -> GenerationResponse:
        return job_response(self.job(job_id))

    def generations(self) -> list[GenerationResponse]:
        jobs = sorted(self.jobs.values(), key=lambda item: item.created_at, reverse=True)
        return [job_response(job) for job in jobs]

    def cancel(self, job_id: str) -> GenerationResponse:
        job = self.job(job_id)
        job.cancelled.set()
        with self.lock:
            if job.state == "queued":
                job.state = "cancelled"
                job.finished_at = utc_now()
        return job_response(job)

    def output(self, name: str) -> Path:
        path = self.outputs_dir / name
        if not OUTPUT_NAME.fullmatch(name) or not path.is_file():
            raise BackendError(404, "IMAGE_OUTPUT_NOT_FOUND", f"Unknown output {name}")
        return path

    def next_job(self) -> GenerationJob | None:
        with self.wake:
            while not self.closed:
                while self.queue:
                    job = self.jobs.get(self.queue.popleft())
                    if job is not None and job.state == "queued":
                        job.state = "running"
                        job.started_at = utc_now()
                        return job
                self.wake.wait()
        return None

    def work(self) -> None:
        while (job := self.next_job()) is not None:
            started = time.monotonic()
            try:
                with self.gpu_lock:
                    self.run(job)
                job.state = "done"
            except GenerationCancelled:
                job.state = "cancelled"
            except BackendError as error:
                job.state, job.error = "error", error.message
            except Exception as error:
                logger.error("Generation %s failed", job.id, exc_info=error)
                job.state, job.error = "error", describe_error(error)
            job.finished_at = utc_now()
            job.elapsed_seconds = round(time.monotonic() - started, 2)

    def run(self, job: GenerationJob) -> None:
        request = job.request
        entry = self.library.ready(request.model_id, ("checkpoint", "diffusers"))
        vae_id = request.pipeline.vae_id
        vae = self.library.ready(vae_id, ("vae",)) if vae_id else None
        loras = [
            (self.library.ready(item.model_id, ("lora",)), item.weight) for item in request.loras
        ]
        seeds = pick_seeds(request.seed, request.batch_size)
        job.seeds = seeds
        result = self.engine.generate(request, entry, vae, loras, seeds, job)
        job.ignored = result.ignored
        self.outputs_dir.mkdir(parents=True, exist_ok=True)
        for index, image in enumerate(result.images):
            seed = seeds[index] if index < len(seeds) else seeds[-1]
            name = f"{job.id}_{index}.png"
            image.save(self.outputs_dir / name, pnginfo=png_parameters(job, seed))
            job.images.append(name)

    def close(self) -> None:
        with self.wake:
            self.closed = True
            self.wake.notify_all()
