from typing import Literal

from app.features.speeches.synthesis import SynthesisRequest
from app.shared.schemas import CamelModel

VoiceSource = Literal["preset", "clone"]


class SynthesizeRequest(CamelModel):
    model: str
    text: str
    source: VoiceSource
    language: str = ""
    gender: str = ""
    preset: str = ""
    reference_path: str = ""
    reference_audio: str = ""
    reference_name: str = ""
    reference_text: str = ""

    def to_request(self) -> SynthesisRequest:
        return SynthesisRequest(
            model=self.model,
            text=self.text,
            source=self.source,
            language=self.language,
            gender=self.gender,
            preset=self.preset,
            reference_path=self.reference_path,
            reference_text=self.reference_text,
        )
