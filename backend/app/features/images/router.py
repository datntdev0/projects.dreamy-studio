from pathlib import Path
from typing import Annotated

from fastapi import APIRouter, Depends, Request
from fastapi.responses import FileResponse, HTMLResponse

from app.features.images.schemas import (
    GenerationRequest,
    GenerationResponse,
    ImageModelResponse,
    ImportModelRequest,
    OptionsResponse,
    RuntimeResponse,
)
from app.features.images.service import ImageService

PLAYGROUND_PATH = "/playground"
PLAYGROUND_FILE = Path(__file__).with_name("playground.html")

router = APIRouter()


def get_images(request: Request) -> ImageService:
    return request.app.state.container.images


ImagesDep = Annotated[ImageService, Depends(get_images)]


@router.get(PLAYGROUND_PATH, response_class=HTMLResponse, include_in_schema=False)
def playground() -> HTMLResponse:
    return HTMLResponse(PLAYGROUND_FILE.read_text(encoding="utf-8"))


@router.get("/images/options", response_model=OptionsResponse)
def image_options(images: ImagesDep) -> OptionsResponse:
    return images.options()


@router.get("/images/models", response_model=list[ImageModelResponse])
def image_models(images: ImagesDep) -> list[ImageModelResponse]:
    return images.model_list()


@router.post("/images/models", response_model=ImageModelResponse, status_code=202)
def image_model_import(body: ImportModelRequest, images: ImagesDep) -> ImageModelResponse:
    return images.import_model(body)


@router.delete("/images/models/{model_id}", response_model=ImageModelResponse)
def image_model_remove(model_id: str, images: ImagesDep) -> ImageModelResponse:
    return images.remove_model(model_id)


@router.get("/images/runtime", response_model=RuntimeResponse)
def image_runtime(images: ImagesDep) -> RuntimeResponse:
    return images.runtime()


@router.post("/images/runtime/unload", response_model=RuntimeResponse)
def image_runtime_unload(images: ImagesDep) -> RuntimeResponse:
    return images.unload()


@router.post("/images/generations", response_model=GenerationResponse, status_code=202)
def image_generate(body: GenerationRequest, images: ImagesDep) -> GenerationResponse:
    return images.submit(body)


@router.get("/images/generations", response_model=list[GenerationResponse])
def image_generations(images: ImagesDep) -> list[GenerationResponse]:
    return images.generations()


@router.get("/images/generations/{job_id}", response_model=GenerationResponse)
def image_generation(job_id: str, images: ImagesDep) -> GenerationResponse:
    return images.generation(job_id)


@router.post("/images/generations/{job_id}/cancel", response_model=GenerationResponse)
def image_generation_cancel(job_id: str, images: ImagesDep) -> GenerationResponse:
    return images.cancel(job_id)


@router.get("/images/outputs/{name}")
def image_output(name: str, images: ImagesDep) -> FileResponse:
    return FileResponse(images.output(name), media_type="image/png")
