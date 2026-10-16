from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response
from fastapi.responses import FileResponse

from app.features.novels.epub import MEDIA_TYPE
from app.features.novels.schemas import (
    InspectRequest,
    InspectResponse,
    ScrapeRequest,
    ScrapeResponse,
)
from app.features.novels.service import NovelService

router = APIRouter()


def get_novels(request: Request) -> NovelService:
    return request.app.state.container.novels


NovelsDep = Annotated[NovelService, Depends(get_novels)]


@router.post("/novels/inspect", response_model=InspectResponse)
def novel_inspect(body: InspectRequest, novels: NovelsDep) -> InspectResponse:
    return novels.inspect(body.source_url)


@router.get("/novels/scrapes", response_model=list[ScrapeResponse])
def scrape_list(novels: NovelsDep) -> list[ScrapeResponse]:
    return novels.scrape_list()


@router.post("/novels/scrapes", response_model=ScrapeResponse, status_code=202)
def scrape_start(body: ScrapeRequest, novels: NovelsDep) -> ScrapeResponse:
    return novels.start_scrape(body.source_url, body.chapters, body.workers, body.properties)


@router.get("/novels/scrapes/{scrape_id}", response_model=ScrapeResponse)
def scrape_view(scrape_id: str, novels: NovelsDep) -> ScrapeResponse:
    return novels.scrape_view(scrape_id)


@router.post("/novels/scrapes/{scrape_id}/cancel", response_model=ScrapeResponse)
def scrape_cancel(scrape_id: str, novels: NovelsDep) -> ScrapeResponse:
    return novels.cancel_scrape(scrape_id)


@router.get("/novels/scrapes/{scrape_id}/package", response_class=FileResponse)
def scrape_package(scrape_id: str, novels: NovelsDep) -> FileResponse:
    path = novels.scrape_package(scrape_id)
    return FileResponse(path, media_type=MEDIA_TYPE, filename=path.name)


@router.delete("/novels/scrapes/{scrape_id}", status_code=204)
def scrape_remove(scrape_id: str, novels: NovelsDep) -> Response:
    novels.remove_scrape(scrape_id)
    return Response(status_code=204)
