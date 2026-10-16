import re

WORD_CHARACTER = re.compile(r"\w")
IMAGE_SIGNATURES = ((b"\xff\xd8\xff", "jpg"), (b"\x89PNG\r\n\x1a\n", "png"))


def absolute_url(source: str) -> str:
    source = (source or "").strip()
    return source if "://" in source else f"https://{source}"


def is_prose(line: str) -> bool:
    return bool(WORD_CHARACTER.search(line))


def clean_lines(text: str, title: str) -> tuple[str, ...]:
    lines = (line.strip() for line in text.replace("\r\n", "\n").splitlines())
    return tuple(line for line in lines if is_prose(line) and line != title)


def image_extension(data: bytes) -> str | None:
    for signature, extension in IMAGE_SIGNATURES:
        if data.startswith(signature):
            return extension
    return None
