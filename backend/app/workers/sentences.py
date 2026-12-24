import re

MIN_LETTERS = 5
SENTENCE_BREAK = re.compile(
    r"""(?:[.!?…]+["'”’»)\]]*(?=\s))|(?:[。！？]+["'”’」』）》]*)|(?:\n)""",
)
ABBREVIATION = re.compile(r"(?:^|[\s(\"“])(?:[A-ZĐ]{1,3}|Dr|Mr|Mrs|Ms|Prof|St|ThS|Tp)\.$")


def count_letters(text: str) -> int:
    return sum(character.isalnum() for character in text)


def split_at_breaks(text: str) -> list[str]:
    pieces: list[str] = []
    start = 0
    for found in SENTENCE_BREAK.finditer(text):
        piece = text[start : found.end()].strip()
        if ABBREVIATION.search(piece):
            continue
        pieces.append(piece)
        start = found.end()
    pieces.append(text[start:].strip())
    return [piece for piece in pieces if piece]


def split_sentences(text: str) -> list[str]:
    sentences: list[str] = []
    pending = ""
    for piece in split_at_breaks(text):
        pending = f"{pending} {piece}".strip()
        if count_letters(pending) >= MIN_LETTERS:
            sentences.append(pending)
            pending = ""
    if pending and sentences:
        sentences[-1] = f"{sentences[-1]} {pending}"
    elif pending:
        sentences.append(pending)
    return sentences
