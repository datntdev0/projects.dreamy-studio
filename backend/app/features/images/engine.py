import base64
import gc
import inspect
import io
import json
import logging
import re
import struct
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from app.features.images.library import ModelEntry
from app.features.images.schemas import GenerationRequest, PipelineOptions
from app.shared.errors import BackendError

logger = logging.getLogger("images.engine")

SCHEDULERS: dict[str, tuple[str, dict[str, Any]]] = {
    "euler": ("EulerDiscreteScheduler", {}),
    "euler_a": ("EulerAncestralDiscreteScheduler", {}),
    "dpmpp_2m": ("DPMSolverMultistepScheduler", {"algorithm_type": "dpmsolver++"}),
    "dpmpp_2m_sde": ("DPMSolverMultistepScheduler", {"algorithm_type": "sde-dpmsolver++"}),
    "dpmpp_sde": ("DPMSolverSinglestepScheduler", {}),
    "unipc": ("UniPCMultistepScheduler", {}),
    "ddim": ("DDIMScheduler", {}),
    "ddpm": ("DDPMScheduler", {}),
    "heun": ("HeunDiscreteScheduler", {}),
    "lms": ("LMSDiscreteScheduler", {}),
    "pndm": ("PNDMScheduler", {}),
    "kdpm2": ("KDPM2DiscreteScheduler", {}),
    "kdpm2_a": ("KDPM2AncestralDiscreteScheduler", {}),
    "deis": ("DEISMultistepScheduler", {}),
    "lcm": ("LCMScheduler", {}),
    "tcd": ("TCDScheduler", {}),
}
SINGLE_FILE_PIPELINES = {
    "sd15": "StableDiffusionPipeline",
    "sd2": "StableDiffusionPipeline",
    "sdxl": "StableDiffusionXLPipeline",
    "sd3": "StableDiffusion3Pipeline",
    "flux": "FluxPipeline",
}
WEIGHT_SUFFIXES = (".safetensors", ".ckpt", ".pt", ".pth", ".bin")
HEADER_LIMIT = 100 * 1024 * 1024


class GenerationCancelled(Exception):
    pass


@dataclass
class LoadedPipeline:
    key: tuple
    model_id: str
    vae_id: str | None
    dtype: str
    offload: str
    text2image: Any
    scheduler_class: str
    scheduler_config: dict[str, Any]
    image2image: Any = None
    adapters: dict[str, str] = field(default_factory=dict)


@dataclass
class GenerationResult:
    images: list[Any]
    seeds: list[int]
    ignored: list[str]


class StepProgress:
    def __init__(self, job: Any) -> None:
        self.job = job

    def __call__(self, pipe: Any, step: int, timestep: Any, callback_kwargs: dict) -> dict:
        self.job.step = step + 1
        self.job.total_steps = int(getattr(pipe, "num_timesteps", 0) or self.job.total_steps)
        if self.job.cancelled.is_set():
            pipe._interrupt = True
        return callback_kwargs


def import_runtime() -> tuple[Any, Any]:
    try:
        import diffusers
        import torch
    except ImportError as error:
        raise BackendError(
            503,
            "IMAGE_RUNTIME_MISSING",
            f"Image runtime missing ({error}); pip install 'dreamy-studio-backend[image]'",
        ) from error
    return torch, diffusers


def weight_file(entry: ModelEntry, directory: Path) -> Path:
    for name in entry.files:
        if name.endswith(WEIGHT_SUFFIXES):
            return directory / name
    raise BackendError(400, "IMAGE_MODEL_FILES", f"{entry.name} has no weight file")


def safetensors_keys(path: Path) -> list[str]:
    if path.suffix != ".safetensors":
        return []
    with path.open("rb") as file:
        size = struct.unpack("<Q", file.read(8))[0]
        if size > HEADER_LIMIT:
            return []
        return list(json.loads(file.read(size)))


def detect_base(path: Path) -> str:
    keys = safetensors_keys(path)
    if any(key.startswith("conditioner.embedders.1") for key in keys):
        return "sdxl"
    if any(
        key.startswith(("double_blocks.", "model.diffusion_model.double_blocks.")) for key in keys
    ):
        return "flux"
    if any("joint_blocks." in key for key in keys):
        return "sd3"
    if any(key.startswith("cond_stage_model.model.") for key in keys):
        return "sd2"
    return "sd15"


def adapter_name(entry_id: str) -> str:
    return "lora_" + re.sub(r"[^a-zA-Z0-9_]", "_", entry_id)


def decode_image(data_url: str) -> Any:
    from PIL import Image

    payload = data_url.split(",", 1)[1] if data_url.startswith("data:") else data_url
    try:
        return Image.open(io.BytesIO(base64.b64decode(payload))).convert("RGB")
    except Exception as error:
        raise BackendError(400, "IMAGE_INIT_INVALID", "Init image is not a valid image") from error


def resize_image(image: Any, width: int, height: int, mode: str) -> Any:
    from PIL import ImageOps

    if mode == "none":
        return image.resize((image.width // 8 * 8, image.height // 8 * 8))
    if mode == "stretch":
        return image.resize((width, height))
    return ImageOps.fit(image, (width, height))


def call_parameters(pipe: Any) -> set[str]:
    return set(inspect.signature(pipe.__call__).parameters)


def expose_text_model(encoder: Any) -> None:
    if encoder is None or hasattr(encoder, "text_model"):
        return
    for _, module in encoder.named_modules():
        if hasattr(module, "final_layer_norm"):
            object.__setattr__(encoder, "text_model", module)
            return


def toggle(enabled: bool, target: Any, on: str, off: str) -> None:
    method = getattr(target, on if enabled else off, None)
    if callable(method):
        method()


class ImageEngine:
    def __init__(self, device: str, models_dir: Path) -> None:
        self.device = device
        self.models_dir = models_dir
        self.loaded: LoadedPipeline | None = None

    def entry_dir(self, entry: ModelEntry) -> Path:
        return self.models_dir / entry.id / "files"

    def unload(self) -> None:
        if self.loaded is None:
            return
        logger.info("Unloading image pipeline %s", self.loaded.model_id)
        self.loaded = None
        gc.collect()
        torch, _ = import_runtime()
        if torch.cuda.is_available():
            torch.cuda.empty_cache()

    def load_vae(self, entry: ModelEntry, dtype: Any) -> Any:
        _, diffusers = import_runtime()
        directory = self.entry_dir(entry)
        if (directory / "config.json").is_file():
            variant = entry.info.get("variant")
            return diffusers.AutoencoderKL.from_pretrained(
                directory, torch_dtype=dtype, variant=variant
            )
        return diffusers.AutoencoderKL.from_single_file(
            weight_file(entry, directory), torch_dtype=dtype
        )

    def load_text2image(self, entry: ModelEntry, kwargs: dict[str, Any]) -> Any:
        _, diffusers = import_runtime()
        directory = self.entry_dir(entry)
        if entry.kind == "diffusers":
            index = json.loads((directory / "model_index.json").read_text(encoding="utf-8"))
            if "safety_checker" in index:
                kwargs.update(safety_checker=None, requires_safety_checker=False)
            if entry.info.get("variant"):
                kwargs["variant"] = entry.info["variant"]
            return diffusers.AutoPipelineForText2Image.from_pretrained(directory, **kwargs)
        path = weight_file(entry, directory)
        base = entry.base if entry.base in SINGLE_FILE_PIPELINES else detect_base(path)
        pipeline_class = getattr(diffusers, SINGLE_FILE_PIPELINES[base])
        logger.info("Loading single file %s as %s", path.name, pipeline_class.__name__)
        return pipeline_class.from_single_file(path, **kwargs)

    def place(self, pipe: Any, offload: str) -> None:
        if offload == "model":
            pipe.enable_model_cpu_offload()
        elif offload == "sequential":
            pipe.enable_sequential_cpu_offload()
        else:
            pipe.to(self.device)

    def ensure(self, entry: ModelEntry, vae: ModelEntry | None, options: PipelineOptions):
        key = (entry.id, vae.id if vae else None, options.dtype, options.offload)
        if self.loaded is not None and self.loaded.key == key:
            return self.loaded
        self.unload()
        torch, _ = import_runtime()
        dtype = getattr(torch, options.dtype)
        kwargs: dict[str, Any] = {"torch_dtype": dtype}
        if vae is not None:
            kwargs["vae"] = self.load_vae(vae, dtype)
        logger.info("Loading image pipeline %s (%s, %s)", entry.id, options.dtype, options.offload)
        pipe = self.load_text2image(entry, kwargs)
        expose_text_model(getattr(pipe, "text_encoder", None))
        self.place(pipe, options.offload)
        self.loaded = LoadedPipeline(
            key=key,
            model_id=entry.id,
            vae_id=vae.id if vae else None,
            dtype=options.dtype,
            offload=options.offload,
            text2image=pipe,
            scheduler_class=type(pipe.scheduler).__name__,
            scheduler_config=dict(pipe.scheduler.config),
        )
        return self.loaded

    def image2image(self, loaded: LoadedPipeline) -> Any:
        if loaded.image2image is None:
            _, diffusers = import_runtime()
            loaded.image2image = diffusers.AutoPipelineForImage2Image.from_pipe(loaded.text2image)
        return loaded.image2image

    def apply_loras(self, loaded: LoadedPipeline, loras: list[tuple[ModelEntry, float]]) -> None:
        pipe = loaded.text2image
        for entry, _ in loras:
            if entry.id in loaded.adapters:
                continue
            name = adapter_name(entry.id)
            logger.info("Loading LoRA %s", entry.id)
            try:
                pipe.load_lora_weights(
                    str(weight_file(entry, self.entry_dir(entry))), adapter_name=name
                )
            except Exception as error:
                raise BackendError(400, "IMAGE_LORA_FAILED", f"{entry.name}: {error}") from error
            loaded.adapters[entry.id] = name
        if loras:
            names = [loaded.adapters[entry.id] for entry, _ in loras]
            pipe.set_adapters(names, adapter_weights=[weight for _, weight in loras])
        elif loaded.adapters:
            pipe.disable_lora()

    def apply_scheduler(self, loaded: LoadedPipeline, pipe: Any, name: str, karras: bool) -> None:
        _, diffusers = import_runtime()
        config = dict(loaded.scheduler_config)
        if name == "default":
            class_name, extra = loaded.scheduler_class, {}
        elif "FlowMatch" in loaded.scheduler_class:
            raise BackendError(400, "IMAGE_SCHEDULER", "Flow-matching models only support default")
        elif name in SCHEDULERS:
            class_name, extra = SCHEDULERS[name]
        else:
            raise BackendError(400, "IMAGE_SCHEDULER", f"Unknown scheduler {name}")
        if karras:
            extra = {**extra, "use_karras_sigmas": True}
        pipe.scheduler = getattr(diffusers, class_name).from_config(config, **extra)

    def apply_memory(self, pipe: Any, options: PipelineOptions) -> None:
        toggle(
            options.attention_slicing, pipe, "enable_attention_slicing", "disable_attention_slicing"
        )
        vae = getattr(pipe, "vae", None)
        if vae is not None:
            toggle(options.vae_slicing, vae, "enable_slicing", "disable_slicing")
            toggle(options.vae_tiling, vae, "enable_tiling", "disable_tiling")

    def arguments(self, request: GenerationRequest, seeds: list[int], job: Any) -> dict[str, Any]:
        torch, _ = import_runtime()
        arguments: dict[str, Any] = {
            "prompt": request.prompt,
            "num_inference_steps": request.steps,
            "guidance_scale": request.guidance_scale,
            "num_images_per_prompt": request.batch_size,
            "generator": [torch.Generator("cpu").manual_seed(seed) for seed in seeds],
            "callback_on_step_end": StepProgress(job),
        }
        if request.negative_prompt:
            arguments["negative_prompt"] = request.negative_prompt
        if request.guidance_rescale > 0:
            arguments["guidance_rescale"] = request.guidance_rescale
        if request.clip_skip > 0:
            arguments["clip_skip"] = request.clip_skip
        if request.mode == "i2i":
            image = decode_image(request.init_image or "")
            arguments["image"] = resize_image(
                image, request.width, request.height, request.resize_mode
            )
            arguments["strength"] = request.strength
        else:
            arguments["width"] = request.width
            arguments["height"] = request.height
        arguments.update(request.extra)
        return arguments

    def generate(
        self,
        request: GenerationRequest,
        entry: ModelEntry,
        vae: ModelEntry | None,
        loras: list[tuple[ModelEntry, float]],
        seeds: list[int],
        job: Any,
    ) -> GenerationResult:
        if request.mode == "i2i" and not request.init_image:
            raise BackendError(400, "IMAGE_INIT_MISSING", "Image to image needs an init image")
        loaded = self.ensure(entry, vae, request.pipeline)
        self.apply_loras(loaded, loras)
        pipe = self.image2image(loaded) if request.mode == "i2i" else loaded.text2image
        self.apply_scheduler(loaded, pipe, request.scheduler, request.karras_sigmas)
        self.apply_memory(pipe, request.pipeline)
        arguments = self.arguments(request, seeds, job)
        accepted = call_parameters(pipe)
        ignored = sorted(name for name in arguments if name not in accepted)
        job.total_steps = request.steps
        output = pipe(**{name: value for name, value in arguments.items() if name in accepted})
        if job.cancelled.is_set():
            raise GenerationCancelled
        return GenerationResult(list(output.images), seeds, ignored)

    def runtime(self) -> dict[str, Any]:
        info: dict[str, Any] = {
            "available": False,
            "message": "",
            "device": self.device,
            "loaded_model_id": self.loaded.model_id if self.loaded else None,
            "loaded_vae_id": self.loaded.vae_id if self.loaded else None,
            "loaded_loras": list(self.loaded.adapters) if self.loaded else [],
            "dtype": self.loaded.dtype if self.loaded else None,
            "offload": self.loaded.offload if self.loaded else None,
            "vram_total_mb": 0,
            "vram_allocated_mb": 0,
            "vram_reserved_mb": 0,
            "torch_version": "",
            "diffusers_version": "",
        }
        try:
            torch, diffusers = import_runtime()
        except BackendError as error:
            info["message"] = error.message
            return info
        info.update(available=True, torch_version=torch.__version__)
        info["diffusers_version"] = diffusers.__version__
        if torch.cuda.is_available():
            mb = 1024 * 1024
            info["vram_total_mb"] = torch.cuda.get_device_properties(0).total_memory // mb
            info["vram_allocated_mb"] = torch.cuda.memory_allocated() // mb
            info["vram_reserved_mb"] = torch.cuda.memory_reserved() // mb
        return info
