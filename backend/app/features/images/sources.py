import json
import re
import threading
import urllib.parse
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Protocol

from app.shared.downloads import CHUNK_SIZE, DownloadCancelled, open_url
from app.shared.errors import BackendError

CIVITAI_API = "https://civitai.com/api/v1"
HF_URL = re.compile(
    r"^https?://huggingface\.co/(?P<repo>[^/]+/[^/?#]+)"
    r"(?:/(?:blob|resolve)/(?P<revision>[^/]+)/(?P<path>[^?#]+))?/?(?:[?#].*)?$"
)
CIVITAI_MODEL = re.compile(r"civitai\.(?:com|green)/models/(?P<model>\d+)")
CIVITAI_VERSION = re.compile(r"modelVersionId=(?P<version>\d+)")
CIVITAI_API_VERSION = re.compile(r"civitai\.(?:com|green)/api/download/models/(?P<version>\d+)")
WEIGHT_SUFFIXES = (".safetensors", ".bin", ".ckpt", ".pt", ".pth")
SKIPPED_SUFFIXES = (".onnx", ".onnx_data", ".msgpack", ".h5", ".pb", ".ot", ".mlmodel", ".png")
SKIPPED_SUFFIXES += (".jpg", ".jpeg", ".webp", ".gif", ".md")
SKIPPED_FOLDERS = ("onnx", "flax", "openvino", "coreml")
CIVITAI_KINDS = {
    "Checkpoint": "checkpoint",
    "LORA": "lora",
    "LoCon": "lora",
    "DoRA": "lora",
    "VAE": "vae",
}
PIPELINE_BASES = {
    "StableDiffusionPipeline": "sd15",
    "StableDiffusionImg2ImgPipeline": "sd15",
    "StableDiffusionXLPipeline": "sdxl",
    "StableDiffusionXLImg2ImgPipeline": "sdxl",
    "StableDiffusion3Pipeline": "sd3",
    "FluxPipeline": "flux",
}


class Fetcher(Protocol):
    def fetch(self, target: Path, cancelled: threading.Event) -> list[str]: ...


@dataclass
class DownloadPlan:
    name: str
    kind: str
    base: str
    total_bytes: int
    fetcher: Fetcher
    info: dict[str, Any] = field(default_factory=dict)


@dataclass(frozen=True)
class HuggingFaceRef:
    repo: str
    revision: str | None
    path: str | None


def parse_huggingface_ref(ref: str) -> HuggingFaceRef:
    text = ref.strip()
    match = HF_URL.match(text)
    if match:
        return HuggingFaceRef(match["repo"], match["revision"], match["path"])
    parts = text.strip("/").split("/")
    if len(parts) < 2:
        raise BackendError(400, "IMAGE_REF_INVALID", f"Not a Hugging Face repo id: {ref!r}")
    path = "/".join(parts[2:]) or None
    return HuggingFaceRef(f"{parts[0]}/{parts[1]}", None, path)


def is_weight(name: str) -> bool:
    return name.endswith(WEIGHT_SUFFIXES)


def is_fp16(name: str) -> bool:
    return ".fp16." in name or ".fp16-" in name


def is_variant(name: str) -> bool:
    return bool(re.search(r"\.(fp16|fp32|bf16|non_ema|ema)[.-]", name))


def folder_weights(names: list[str]) -> list[str]:
    weights = [name for name in names if is_weight(name)]
    safetensors = [name for name in weights if name.endswith(".safetensors")]
    pool = safetensors or weights
    fp16 = [name for name in pool if is_fp16(name)]
    return fp16 or [name for name in pool if not is_variant(name)] or pool


def select_diffusers_files(files: dict[str, int]) -> tuple[list[str], str | None]:
    folders: dict[str, list[str]] = {}
    for name in files:
        if "/" not in name or name.split("/")[0] in SKIPPED_FOLDERS:
            continue
        if name.endswith(SKIPPED_SUFFIXES):
            continue
        folders.setdefault(name.split("/")[0], []).append(name)
    selected = ["model_index.json"]
    variant = None
    for names in folders.values():
        weights = folder_weights(names)
        if any(is_fp16(name) for name in weights):
            variant = "fp16"
        selected.extend(name for name in names if not is_weight(name))
        selected.extend(weights)
    return selected, variant


def guess_file_kind(path: str) -> str:
    lowered = path.lower()
    if "lora" in lowered or "lycoris" in lowered:
        return "lora"
    if "vae" in lowered:
        return "vae"
    return "checkpoint"


class HuggingFaceSnapshot:
    def __init__(self, repo: str, revision: str | None, files: list[str], token: str | None):
        self.repo = repo
        self.revision = revision
        self.files = files
        self.token = token

    def fetch(self, target: Path, cancelled: threading.Event) -> list[str]:
        from huggingface_hub import hf_hub_download

        for name in self.files:
            if cancelled.is_set():
                raise DownloadCancelled
            hf_hub_download(
                self.repo,
                name,
                revision=self.revision,
                local_dir=target,
                token=self.token,
            )
        return self.files


class UrlFile:
    def __init__(self, url: str, file_name: str, headers: dict[str, str] | None = None):
        self.url = url
        self.file_name = file_name
        self.headers = headers or {}

    def fetch(self, target: Path, cancelled: threading.Event) -> list[str]:
        destination = target / self.file_name
        partial = destination.with_name(f"{destination.name}.part")
        with open_url(self.url, self.headers, timeout=120) as response, partial.open("wb") as file:
            while chunk := response.read(CHUNK_SIZE):
                if cancelled.is_set():
                    raise DownloadCancelled
                file.write(chunk)
        partial.replace(destination)
        return [self.file_name]


def huggingface_files(repo: str, revision: str | None, token: str | None) -> dict[str, int]:
    from huggingface_hub import HfApi

    try:
        info = HfApi(token=token).model_info(repo, revision=revision, files_metadata=True)
    except Exception as error:
        raise BackendError(400, "IMAGE_REF_NOT_FOUND", f"Hugging Face: {error}") from error
    return {sibling.rfilename: sibling.size or 0 for sibling in info.siblings or []}


def read_hf_json(repo: str, revision: str | None, name: str, token: str | None) -> dict:
    from huggingface_hub import hf_hub_download

    path = hf_hub_download(repo, name, revision=revision, token=token)
    return json.loads(Path(path).read_text(encoding="utf-8"))


def plan_huggingface_file(
    ref: HuggingFaceRef, files: dict[str, int], kind: str | None, token, name: str | None = None
):
    if ref.path not in files:
        raise BackendError(400, "IMAGE_REF_NOT_FOUND", f"{ref.path} is not in {ref.repo}")
    return DownloadPlan(
        name=name or Path(ref.path).stem,
        kind=kind or guess_file_kind(ref.path),
        base="auto",
        total_bytes=files[ref.path],
        fetcher=HuggingFaceSnapshot(ref.repo, ref.revision, [ref.path], token),
        info={"fileName": ref.path, "url": f"https://huggingface.co/{ref.repo}"},
    )


def plan_huggingface_pipeline(ref: HuggingFaceRef, files: dict[str, int], token):
    index = read_hf_json(ref.repo, ref.revision, "model_index.json", token)
    selected, variant = select_diffusers_files(files)
    pipeline_class = str(index.get("_class_name", ""))
    return DownloadPlan(
        name=ref.repo.split("/")[1],
        kind="diffusers",
        base=PIPELINE_BASES.get(pipeline_class, "other"),
        total_bytes=sum(files.get(name, 0) for name in selected),
        fetcher=HuggingFaceSnapshot(ref.repo, ref.revision, selected, token),
        info={
            "pipelineClass": pipeline_class,
            "variant": variant,
            "components": sorted(key for key in index if not key.startswith("_")),
            "url": f"https://huggingface.co/{ref.repo}",
        },
    )


def plan_huggingface_vae(ref: HuggingFaceRef, files: dict[str, int], token):
    roots = [name for name in files if "/" not in name]
    standard = [name for name in roots if name.startswith("diffusion_pytorch_model")]
    weights = folder_weights(standard or roots)
    selected = ["config.json", *weights]
    return DownloadPlan(
        name=ref.repo.split("/")[1],
        kind="vae",
        base="auto",
        total_bytes=sum(files.get(name, 0) for name in selected),
        fetcher=HuggingFaceSnapshot(ref.repo, ref.revision, selected, token),
        info={"variant": "fp16" if any(is_fp16(n) for n in weights) else None},
    )


def plan_huggingface(ref_text: str, kind: str | None, token: str | None) -> DownloadPlan:
    ref = parse_huggingface_ref(ref_text)
    files = huggingface_files(ref.repo, ref.revision, token)
    if ref.path:
        return plan_huggingface_file(ref, files, kind, token)
    if "model_index.json" in files:
        return plan_huggingface_pipeline(ref, files, token)
    if "config.json" in files:
        config = read_hf_json(ref.repo, ref.revision, "config.json", token)
        if config.get("_class_name") == "AutoencoderKL":
            return plan_huggingface_vae(ref, files, token)
    singles = [name for name in files if "/" not in name and name.endswith(".safetensors")]
    if len(singles) == 1:
        single = HuggingFaceRef(ref.repo, ref.revision, singles[0])
        return plan_huggingface_file(single, files, kind, token, ref.repo.split("/")[1])
    raise BackendError(
        400,
        "IMAGE_REF_AMBIGUOUS",
        f"{ref.repo} has no model_index.json; pick a file: {', '.join(singles[:10]) or 'none'}",
    )


def civitai_base(base_model: str) -> str:
    lowered = base_model.lower()
    if lowered.startswith("sd 1"):
        return "sd15"
    if lowered.startswith("sd 2"):
        return "sd2"
    if lowered.startswith("sd 3"):
        return "sd3"
    if "flux" in lowered:
        return "flux"
    if any(name in lowered for name in ("sdxl", "pony", "illustrious", "noobai")):
        return "sdxl"
    return "other"


def civitai_json(path: str, token: str | None) -> dict:
    headers = {"Accept": "application/json", "Content-Type": "application/json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    try:
        with open_url(f"{CIVITAI_API}{path}", headers) as response:
            return json.loads(response.read().decode("utf-8"))
    except Exception as error:
        raise BackendError(400, "IMAGE_REF_NOT_FOUND", f"Civitai: {error}") from error


def civitai_version(ref: str, token: str | None) -> dict:
    text = ref.strip()
    version = CIVITAI_VERSION.search(text) or CIVITAI_API_VERSION.search(text)
    if version:
        return civitai_json(f"/model-versions/{version['version']}", token)
    if text.isdigit():
        return civitai_json(f"/model-versions/{text}", token)
    model = CIVITAI_MODEL.search(text)
    if not model:
        raise BackendError(400, "IMAGE_REF_INVALID", f"Not a Civitai model url or id: {ref!r}")
    versions = civitai_json(f"/models/{model['model']}", token).get("modelVersions") or []
    if not versions:
        raise BackendError(400, "IMAGE_REF_NOT_FOUND", "Civitai model has no versions")
    return civitai_json(f"/model-versions/{versions[0]['id']}", token)


def civitai_file(files: list[dict]) -> dict:
    safetensors = [item for item in files if item.get("metadata", {}).get("format") == "SafeTensor"]
    models = [item for item in safetensors if item.get("type") in ("Model", None)]
    primary = [item for item in models if item.get("primary")]
    picked = primary or models or safetensors or files
    if not picked:
        raise BackendError(400, "IMAGE_REF_NOT_FOUND", "Civitai version has no files")
    return picked[0]


def with_token(url: str, token: str | None) -> str:
    if not token:
        return url
    separator = "&" if urllib.parse.urlparse(url).query else "?"
    return f"{url}{separator}token={urllib.parse.quote(token)}"


def plan_civitai(ref: str, kind: str | None, token: str | None) -> DownloadPlan:
    version = civitai_version(ref, token)
    model = version.get("model") or {}
    model_type = str(model.get("type", ""))
    resolved = kind or CIVITAI_KINDS.get(model_type)
    if resolved is None:
        raise BackendError(400, "IMAGE_KIND_UNSUPPORTED", f"Civitai type {model_type} unsupported")
    file = civitai_file(version.get("files") or [])
    base_model = str(version.get("baseModel", ""))
    return DownloadPlan(
        name=f"{model.get('name', 'civitai')} {version.get('name', '')}".strip(),
        kind=resolved,
        base=civitai_base(base_model),
        total_bytes=int(float(file.get("sizeKB", 0)) * 1024),
        fetcher=UrlFile(with_token(file["downloadUrl"], token), file["name"]),
        info={
            "baseModel": base_model,
            "modelType": model_type,
            "trainedWords": version.get("trainedWords") or [],
            "fileName": file["name"],
            "url": f"https://civitai.com/models/{version.get('modelId')}?modelVersionId={version.get('id')}",
        },
    )


def plan_download(source: str, ref: str, kind: str | None, hf_token, civitai_token):
    if source == "huggingface":
        return plan_huggingface(ref, kind, hf_token)
    return plan_civitai(ref, kind, civitai_token)
