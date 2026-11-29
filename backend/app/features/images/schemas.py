from typing import Any, Literal

from pydantic import Field

from app.shared.schemas import CamelModel

ModelSource = Literal["huggingface", "civitai"]
ModelKind = Literal["checkpoint", "diffusers", "lora", "vae"]
ModelBase = Literal["auto", "sd15", "sd2", "sdxl", "sd3", "flux", "other"]
ModelState = Literal["downloading", "ready", "error"]
GenerationMode = Literal["t2i", "i2i"]
GenerationState = Literal["queued", "running", "done", "error", "cancelled"]
Dtype = Literal["float16", "bfloat16", "float32"]
Offload = Literal["none", "model", "sequential"]
ResizeMode = Literal["crop", "stretch", "none"]


class ImportModelRequest(CamelModel):
    source: ModelSource
    ref: str = Field(min_length=1)
    kind: ModelKind | None = None
    base: ModelBase = "auto"
    name: str | None = None
    hf_token: str | None = None
    civitai_token: str | None = None


class ImageModelResponse(CamelModel):
    id: str
    name: str
    source: ModelSource
    ref: str
    kind: ModelKind
    base: str
    state: ModelState
    received_bytes: int
    total_bytes: int
    error: str
    files: list[str]
    created_at: str
    info: dict[str, Any]


class LoraSelection(CamelModel):
    model_id: str
    weight: float = Field(1.0, ge=-4, le=4)


class PipelineOptions(CamelModel):
    dtype: Dtype = "float16"
    offload: Offload = "none"
    vae_id: str | None = None
    attention_slicing: bool = False
    vae_slicing: bool = False
    vae_tiling: bool = False


class GenerationRequest(CamelModel):
    model_id: str
    mode: GenerationMode = "t2i"
    prompt: str = ""
    negative_prompt: str = ""
    width: int = Field(512, ge=64, le=2048, multiple_of=8)
    height: int = Field(512, ge=64, le=2048, multiple_of=8)
    steps: int = Field(25, ge=1, le=150)
    guidance_scale: float = Field(7.0, ge=0, le=30)
    guidance_rescale: float = Field(0.0, ge=0, le=1)
    seed: int = Field(-1, ge=-1, le=2**32 - 1)
    batch_size: int = Field(1, ge=1, le=8)
    scheduler: str = "default"
    karras_sigmas: bool = False
    clip_skip: int = Field(0, ge=0, le=12)
    strength: float = Field(0.6, ge=0, le=1)
    init_image: str | None = None
    resize_mode: ResizeMode = "crop"
    loras: list[LoraSelection] = Field(default_factory=list)
    pipeline: PipelineOptions = Field(default_factory=PipelineOptions)
    extra: dict[str, Any] = Field(default_factory=dict)


class GenerationResponse(CamelModel):
    id: str
    state: GenerationState
    step: int
    total_steps: int
    images: list[str]
    seeds: list[int]
    ignored: list[str]
    error: str
    created_at: str
    started_at: str | None
    finished_at: str | None
    elapsed_seconds: float | None
    request: dict[str, Any]


class RuntimeResponse(CamelModel):
    available: bool
    message: str
    device: str
    loaded_model_id: str | None
    loaded_vae_id: str | None
    loaded_loras: list[str]
    dtype: str | None
    offload: str | None
    vram_total_mb: int
    vram_allocated_mb: int
    vram_reserved_mb: int
    torch_version: str
    diffusers_version: str


class BasePreset(CamelModel):
    width: int
    height: int
    steps: int
    guidance_scale: float
    scheduler: str


class OptionsResponse(CamelModel):
    schedulers: list[str]
    bases: list[str]
    kinds: list[str]
    dtypes: list[str]
    offloads: list[str]
    resize_modes: list[str]
    presets: dict[str, BasePreset]
