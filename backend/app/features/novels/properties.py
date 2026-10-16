from dataclasses import replace

from app.features.novels.crawlers.models import NovelInfo

PROPERTY_PREFIX = "dreamy"
PROPERTY_NAMESPACE = "https://dreamy-studio.app/epub#"
LANGUAGES = frozenset({"en", "vi", "zh", "ja", "ko"})
PROPERTIES = ("title", "name", "author", "lang", "description", "tags")


def split_tags(value: str) -> tuple[str, ...]:
    return tuple(tag for tag in (part.strip() for part in value.split(",")) if tag)


def validate_properties(properties: dict[str, str]) -> dict[str, str]:
    unknown = sorted(set(properties) - set(PROPERTIES))
    if unknown:
        raise ValueError(
            f"Unknown properties {', '.join(unknown)}. Supported: {', '.join(PROPERTIES)}"
        )
    cleaned = {key: value.strip() for key, value in properties.items()}
    if "title" in cleaned and not cleaned["title"]:
        raise ValueError("The title property must not be empty")
    language = cleaned.get("lang", "en").lower().replace("_", "-").split("-")[0]
    if language not in LANGUAGES:
        raise ValueError(f"Unsupported lang '{cleaned['lang']}'. Supported: {', '.join(LANGUAGES)}")
    return cleaned


def apply_properties(info: NovelInfo, properties: dict[str, str]) -> NovelInfo:
    changes: dict[str, object] = {key: value for key, value in properties.items() if key != "tags"}
    if "tags" in properties:
        changes["genres"] = split_tags(properties["tags"])
    return replace(info, **changes)


def custom_properties(info: NovelInfo, properties: dict[str, str]) -> dict[str, str]:
    return {"name": info.name or info.title, **properties}
