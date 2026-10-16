import uuid
import zipfile
from datetime import UTC, datetime
from pathlib import Path
from xml.sax.saxutils import escape, quoteattr

from app.features.novels.crawlers.models import ChapterText, Cover, NovelInfo
from app.features.novels.properties import (
    PROPERTY_NAMESPACE,
    PROPERTY_PREFIX,
    custom_properties,
)

EXTENSION = "epub"
MEDIA_TYPE = "application/epub+zip"
MAX_CHAPTERS = 10_000
MIN_NUMBER_WIDTH = 4
ROOT = "OEBPS"
XML_DECLARATION = '<?xml version="1.0" encoding="utf-8"?>'
COVER_MEDIA_TYPES = {"jpg": "image/jpeg", "png": "image/png"}
ALLOWED_CONTROLS = frozenset("\t\n\r")

CONTAINER = f"""{XML_DECLARATION}
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="{ROOT}/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>
"""


def clean(text: str) -> str:
    return "".join(char for char in text if char >= " " or char in ALLOWED_CONTROLS)


def text_of(value: str) -> str:
    return escape(clean(value))


def attribute_of(value: str) -> str:
    return quoteattr(clean(value))


def chapter_paths(count: int) -> list[str]:
    width = max(len(str(count)), MIN_NUMBER_WIDTH)
    return [f"text/chapter-{number:0{width}d}.xhtml" for number in range(1, count + 1)]


def chapter_document(chapter: ChapterText, lang: str) -> str:
    paragraphs = "\n".join(f"    <p>{text_of(line)}</p>" for line in chapter.lines)
    return f"""{XML_DECLARATION}
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" \
lang={attribute_of(lang)} xml:lang={attribute_of(lang)}>
<head>
  <meta charset="utf-8"/>
  <title>{text_of(chapter.title)}</title>
</head>
<body>
  <section epub:type="chapter">
    <h1>{text_of(chapter.title)}</h1>
{paragraphs}
  </section>
</body>
</html>
"""


def nav_document(info: NovelInfo, chapters: list[ChapterText], paths: list[str]) -> str:
    items = "\n".join(
        f"      <li><a href={attribute_of(path)}>{text_of(chapter.title)}</a></li>"
        for path, chapter in zip(paths, chapters)
    )
    return f"""{XML_DECLARATION}
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops">
<head>
  <meta charset="utf-8"/>
  <title>{text_of(info.title)}</title>
</head>
<body>
  <nav epub:type="toc" id="toc">
    <h1>{text_of(info.title)}</h1>
    <ol>
{items}
    </ol>
  </nav>
</body>
</html>
"""


def ncx_document(
    identifier: str, info: NovelInfo, chapters: list[ChapterText], paths: list[str]
) -> str:
    points = "\n".join(
        f'    <navPoint id="point-{number}" playOrder="{number}">'
        f"<navLabel><text>{text_of(chapter.title)}</text></navLabel>"
        f"<content src={attribute_of(path)}/></navPoint>"
        for number, (path, chapter) in enumerate(zip(paths, chapters), start=1)
    )
    return f"""{XML_DECLARATION}
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
  <head><meta name="dtb:uid" content={attribute_of(identifier)}/></head>
  <docTitle><text>{text_of(info.title)}</text></docTitle>
  <navMap>
{points}
  </navMap>
</ncx>
"""


def metadata_block(
    identifier: str, info: NovelInfo, properties: dict[str, str], cover: Cover | None
) -> str:
    lines = [
        f'    <dc:identifier id="book-id">{text_of(identifier)}</dc:identifier>',
        f"    <dc:title>{text_of(info.title)}</dc:title>",
        f"    <dc:language>{text_of(info.lang)}</dc:language>",
    ]
    if info.author:
        lines.append(f"    <dc:creator>{text_of(info.author)}</dc:creator>")
    if info.description:
        lines.append(f"    <dc:description>{text_of(info.description)}</dc:description>")
    lines.extend(f"    <dc:subject>{text_of(genre)}</dc:subject>" for genre in info.genres)
    lines.append(f"    <dc:source>{text_of(info.source_url)}</dc:source>")
    modified = datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
    lines.append(f'    <meta property="dcterms:modified">{modified}</meta>')
    if cover:
        lines.append('    <meta name="cover" content="cover-image"/>')
    lines.extend(
        f'    <meta property="{PROPERTY_PREFIX}:{key}">{text_of(value)}</meta>'
        for key, value in custom_properties(info, properties).items()
    )
    return "\n".join(lines)


def package_document(
    identifier: str,
    info: NovelInfo,
    chapters: list[ChapterText],
    paths: list[str],
    cover: Cover | None,
    properties: dict[str, str],
) -> str:
    items = [
        '    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>',
        '    <item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>',
    ]
    if cover:
        items.append(
            f'    <item id="cover-image" href="images/cover.{cover.extension}" '
            f'media-type="{COVER_MEDIA_TYPES[cover.extension]}" properties="cover-image"/>'
        )
    items.extend(
        f'    <item id="chapter-{number}" href={attribute_of(path)} '
        'media-type="application/xhtml+xml"/>'
        for number, path in enumerate(paths, start=1)
    )
    spine = "\n".join(
        f'    <itemref idref="chapter-{number}"/>' for number in range(1, len(paths) + 1)
    )
    metadata = metadata_block(identifier, info, properties, cover)
    return f"""{XML_DECLARATION}
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="book-id" \
prefix="{PROPERTY_PREFIX}: {PROPERTY_NAMESPACE}" xml:lang={attribute_of(info.lang)}>
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
{metadata}
  </metadata>
  <manifest>
{chr(10).join(items)}
  </manifest>
  <spine toc="ncx">
{spine}
  </spine>
</package>
"""


def write_entries(
    path: Path,
    info: NovelInfo,
    chapters: list[ChapterText],
    cover: Cover | None,
    properties: dict[str, str],
) -> None:
    identifier = f"urn:uuid:{uuid.uuid5(uuid.NAMESPACE_URL, info.source_url)}"
    paths = chapter_paths(len(chapters))
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("mimetype", MEDIA_TYPE, zipfile.ZIP_STORED)
        archive.writestr("META-INF/container.xml", CONTAINER)
        package = package_document(identifier, info, chapters, paths, cover, properties)
        archive.writestr(f"{ROOT}/content.opf", package)
        archive.writestr(f"{ROOT}/nav.xhtml", nav_document(info, chapters, paths))
        archive.writestr(f"{ROOT}/toc.ncx", ncx_document(identifier, info, chapters, paths))
        if cover:
            archive.writestr(f"{ROOT}/images/cover.{cover.extension}", cover.data)
        for entry, chapter in zip(paths, chapters):
            archive.writestr(f"{ROOT}/{entry}", chapter_document(chapter, info.lang))


def write_package(
    destination: Path,
    info: NovelInfo,
    chapters: list[ChapterText],
    cover: Cover | None,
    properties: dict[str, str],
) -> None:
    destination.parent.mkdir(parents=True, exist_ok=True)
    partial = destination.with_name(f"{destination.name}.part")
    try:
        write_entries(partial, info, chapters, cover, properties)
        partial.replace(destination)
    finally:
        partial.unlink(missing_ok=True)
