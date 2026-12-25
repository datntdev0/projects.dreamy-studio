from dataclasses import dataclass
from pathlib import Path
from typing import Any

from app.features.models.downloader import ModelDownloader
from app.features.speeches.cache import CachedAudio, TtsCache, cache_key
from app.features.speeches.subtitles import Cue, build_srt
from app.features.speeches.worker_host import WorkerError, WorkerHost, WorkerSpec
from app.shared.catalog import CatalogModel, VoicePreset
from app.shared.downloads import file_sha256
from app.shared.errors import BackendError

MAX_TEXT_LENGTH = 5000
LOAD_TIMEOUT = 600.0
SYNTHESIZE_TIMEOUT = 300.0
SYNTHESIZE_TIMEOUT_PER_CHARACTER = 0.18
ENGINE_REVISIONS = {"engine_omnivoice": 2, "engine_vieneu": 2}
PRESET_SOURCE = "preset"
CLONE_SOURCE = "clone"
ERROR_STATUS = {
    "TEXT_EMPTY": 422,
    "PRESET_UNKNOWN": 422,
    "SOURCE_UNSUPPORTED": 422,
    "REFERENCE_MISSING": 422,
    "PROMPT_INVALID": 422,
    "REFERENCE_INVALID": 422,
    "MODEL_NOT_INSTALLED": 409,
    "WORKER_TIMEOUT": 504,
}


@dataclass(frozen=True)
class SynthesisRequest:
    model: str
    text: str
    source: str
    language: str = ""
    gender: str = ""
    preset: str = ""
    reference_path: str = ""
    reference_text: str = ""


@dataclass(frozen=True)
class SynthesisResult:
    content: bytes
    duration_ms: int
    sample_rate: int
    cached: bool
    subtitles: str


def reject(code: str, message: str) -> BackendError:
    return BackendError(ERROR_STATUS.get(code, 422), code, message)


def check_text(text: str) -> str:
    stripped = text.strip()
    if not stripped:
        raise reject("TEXT_EMPTY", "Sample text is empty")
    if len(stripped) > MAX_TEXT_LENGTH:
        raise reject("TEXT_TOO_LONG", f"Sample text exceeds {MAX_TEXT_LENGTH} characters")
    return stripped


def check_reference(path: str) -> Path:
    reference = Path(path)
    if not path or not reference.is_absolute() or not reference.is_file():
        raise reject("REFERENCE_MISSING", "Reference audio is missing")
    return reference


def find_preset(model: CatalogModel, preset_id: str) -> VoicePreset:
    for preset in model.presets:
        if preset.id == preset_id:
            return preset
    raise reject("PRESET_UNKNOWN", f"Unknown preset voice '{preset_id}'")


def check_voice(model: CatalogModel, request: SynthesisRequest) -> dict[str, Any]:
    if request.source not in model.sources:
        raise reject("SOURCE_UNSUPPORTED", f"{model.name} does not support {request.source} voices")
    voice: dict[str, Any] = {
        "source": request.source,
        "language": request.language,
        "gender": request.gender,
    }
    if request.source == PRESET_SOURCE:
        preset = find_preset(model, request.preset)
        voice["preset"] = preset.id
        if preset.prompt:
            voice["prompt"] = preset.prompt
    if request.source == CLONE_SOURCE:
        voice["referencePath"] = str(check_reference(request.reference_path))
        voice.update(reference_text_field(request.reference_text))
    return voice


def reference_text_field(text: str) -> dict[str, str]:
    stripped = text.strip()
    return {"referenceText": stripped} if stripped else {}


def with_reference_digest(voice: dict[str, Any]) -> dict[str, Any]:
    reference = voice.get("referencePath")
    if reference is None:
        return voice
    return {**voice, "referenceSha256": file_sha256(Path(reference))}


def fingerprint(voice: dict[str, Any]) -> dict[str, Any]:
    if voice.get("referencePath") is None:
        return voice
    return {**voice, "referencePath": None}


def engine_revision(engine: str) -> dict[str, int]:
    revision = ENGINE_REVISIONS.get(engine)
    return {} if revision is None else {"engineRevision": revision}


def synthesize_timeout(text: str) -> float:
    return SYNTHESIZE_TIMEOUT + SYNTHESIZE_TIMEOUT_PER_CHARACTER * len(text)


def worker_failure(error: WorkerError) -> BackendError:
    return BackendError(ERROR_STATUS.get(error.code, 500), error.code, error.message)


def speech_result(text: str, audio: CachedAudio, cached: bool) -> SynthesisResult:
    return SynthesisResult(
        content=audio.path.read_bytes(),
        duration_ms=audio.duration_ms,
        sample_rate=audio.sample_rate,
        cached=cached,
        subtitles=build_srt([Cue(text, 0, audio.duration_ms)]),
    )


class Synthesizer:
    def __init__(
        self,
        workers: WorkerHost,
        cache: TtsCache,
        device: str,
        engine_override: str | None = None,
    ) -> None:
        self.workers = workers
        self.cache = cache
        self.device = device
        self.engine_override = engine_override

    def spec(self, downloader: ModelDownloader) -> WorkerSpec:
        if self.engine_override:
            return WorkerSpec(key=self.engine_override, engine=self.engine_override)
        runtime = downloader.runtime
        engine = downloader.model.engine
        if runtime is None or engine is None:
            raise reject("ENGINE_UNSUPPORTED", f"{downloader.model.name} cannot synthesize yet")
        return WorkerSpec(key=runtime.key, engine=engine, site_dirs=(runtime.site_dir,))

    def check_installed(self, downloader: ModelDownloader) -> None:
        state = downloader.status().state
        if state == "downloading":
            raise BackendError(409, "MODEL_BUSY", f"{downloader.model.name} is downloading")
        if state != "installed":
            raise reject("MODEL_NOT_INSTALLED", f"{downloader.model.name} is not installed")

    def revision(self, downloader: ModelDownloader) -> str:
        manifest = downloader.slot.manifest() or {}
        return str(manifest.get("completedAt", ""))

    def worker_voice(
        self, downloader: ModelDownloader, spec: WorkerSpec, voice: dict[str, Any]
    ) -> dict[str, Any]:
        digest = voice.get("referenceSha256")
        if digest is None:
            return voice
        model = downloader.model
        key = cache_key(
            {
                "model": model.id,
                "revision": self.revision(downloader),
                "engine": spec.engine,
                "referenceSha256": digest,
                **reference_text_field(voice.get("referenceText", "")),
            }
        )
        return {**voice, "promptPath": str(self.cache.prompt_path(model.id, key))}

    def synthesize(self, downloader: ModelDownloader, request: SynthesisRequest) -> SynthesisResult:
        model = downloader.model
        spec = self.spec(downloader)
        self.check_installed(downloader)
        text = check_text(request.text)
        voice = with_reference_digest(check_voice(model, request))
        key = cache_key(
            {
                "model": model.id,
                "revision": self.revision(downloader),
                "engine": spec.engine,
                **engine_revision(spec.engine),
                "text": text,
                "voice": fingerprint(voice),
            }
        )
        with self.cache.key_lock(key):
            cached = self.cache.get(model.id, key)
            if cached is not None:
                return speech_result(text, cached, cached=True)
            audio = self.render(downloader, spec, key, text, voice)
            return speech_result(text, audio, cached=False)

    def render(
        self,
        downloader: ModelDownloader,
        spec: WorkerSpec,
        key: str,
        text: str,
        voice: dict[str, Any],
    ) -> CachedAudio:
        model = downloader.model
        partial = self.cache.partial_path(model.id, key)
        load = {
            "model": model.id,
            "modelDir": str(downloader.target),
            "device": self.device,
            "options": model.engine_options,
        }
        job = {
            "text": text,
            "voice": self.worker_voice(downloader, spec, voice),
            "outPath": str(partial),
        }
        try:
            result = self.workers.run(
                spec,
                [
                    ("load", load, LOAD_TIMEOUT),
                    ("synthesize", job, synthesize_timeout(text)),
                ],
            )
        except WorkerError as error:
            partial.unlink(missing_ok=True)
            raise worker_failure(error) from error
        if not partial.is_file():
            raise BackendError(500, "SYNTHESIS_FAILED", "Engine did not produce audio")
        meta = {"durationMs": int(result["durationMs"]), "sampleRate": int(result["sampleRate"])}
        return self.cache.put(model.id, key, partial, meta)
