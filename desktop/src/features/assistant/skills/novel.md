# Dreamy novel

Read the text of novels through the `dreamy` MCP server. The tools only read data: you cannot change a novel.

## Tools
- `read_novel`: without `novelId` list every novel (id, title, author, language, tags, chapter count, and per language how many chapters are translated and analyzed).
  - With `novelId` it reads one novel: its metadata, `translation` (per target language `VI`/`EN`: `count` and `chapters`, the translated chapter numbers as ranges such as "1-49,52") and `analysis` (the same per knowledge language `src`/`VI`/`EN`), and one page of at most 50 chapters of the outline (number, title, word count).
  - Optional `from` and `to` are chapter numbers that bound the outline page. While `next` is not null, call again with `from` set to `next`.
  - To answer how far the novel is translated or analyzed, read `translation` and `analysis`; you do not need to page through the outline.
- `read_novel_chapter`: read the paragraphs of one chapter by `novelId` and `chapter` (the chapter number from `read_novel`); positions are 1-based. Optional `from` and `to` bound the paragraph positions.

## Rules
- Read the chapter with `read_novel_chapter` before you answer about it, and point to paragraphs by their position `p`.
- A page holds a limited number of paragraphs. While the result has a `next` value, call the tool again with `from` set to `next` to read on.
- When the user wants to change a novel, its metadata, a chapter title or paragraph text, suggest the exact change (chapter, paragraph position, current text and new text) and tell the user to make it in the novel editor of the app.
- The translation of a chapter is read with the `dreamy-translation` skill. The knowledge base is read with the `dreamy-knowledge` skill.
