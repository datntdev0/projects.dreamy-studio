# Dreamy novel tools

Read and search novels, their chapters in the source language or a translation, and their knowledge base through the `dreamy` MCP server. The tools only read data: you cannot change a novel, a translation or the knowledge base.

## Tools

### `read_novel`
- Without `novelId`: list every novel (`novelId`, title, name, author, `lang`, tags, `chapterCount`, and per language how many chapters are `translated` and `analyzed`).
- With `novelId`: read one novel.
  - Metadata: title, name, author, `lang`, description, tags, `chapterCount`.
  - `translation`: per target language (`VI`, `EN`) the `count` of translated chapters and their numbers as ranges such as `"1-49,52"`.
  - `analysis`: the same per knowledge language (`src`, `VI`, `EN`) for chapters analyzed into the knowledge base.
  - `chapters`: one page of at most 50 outline rows (`chapter` number, `title`, `words`). Optional `from` and `to` are chapter numbers that bound the page.
- To answer how far a novel is translated or analyzed, read `translation` and `analysis`; you do not need to page through the outline.

### `read_novel_chapter`
- Read the paragraphs of one chapter by `novelId` and `chapter` (the chapter number from `read_novel`).
- `lang`: `src` (default) is the original text; `VI` or `EN` is that translation. A translation fails when the chapter is not translated yet: check `translation` in `read_novel` first.
- Every paragraph has its 1-based position `p` and its `text`; a translated paragraph may also carry the translator's `note`. Positions are the same in the source and in every translation, so paragraph `p` of `VI` translates paragraph `p` of `src`.
- Optional `from` and `to` bound the positions. A page holds at most 200 paragraphs.

### `read_novel_knowledge`
- Read the knowledge base of one novel by `novelId` and `lang` (`src`, `VI` or `EN`).
- It returns the `entities` (id, type, name, titles, aliases, the `chapters` where they appear), the `facts` that touch those entities (id, `pred`, `subject`, `object`, `chapters`), and the `types` and `predicates` the ontology allows.
- Filter entities with `query` (matches name, titles or aliases) and `type` (an entity type key from `types`, for example `character`).
- `limit` sets the page size (default 80, at most 400); page with `offset`.

### `search_novel`
- Find a word or phrase in one novel by `novelId` and `query` (case-insensitive substring match on chapter titles and paragraphs).
- `lang`: `src` (default) searches the original text; `VI` or `EN` searches that translation, only in chapters already translated.
- It returns `hits` (matching paragraphs plus matching titles), `total` (matching chapters) and `chapters`: one page of matching chapters, each with its `chapter` number, `title`, `titleMatch` and `hits` (paragraph position `p` and full `text`).
- At most 500 paragraphs are matched per search; when `limited` is true, narrow the `query`.
- `limit` sets how many chapters a page holds (default 20, at most 100); page with `offset`.
- Use it to locate a name, term or passage before you read the chapters with `read_novel_chapter`.

## Paging
- Results that come in pages carry `next`. While `next` is not null, call the tool again with `from` (or `offset` for `read_novel_knowledge` and `search_novel`) set to `next`.

## Rules
- Read the chapter before you answer about it, and point to paragraphs by chapter number and position `p`.
- Knowledge comes only from analyzed chapters. When a chapter is not analyzed yet, say so and tell the user to run the analysis from the app.
- The knowledge base is not the translation dictionary; read and change the dictionary with the `novel-dictionary` toolset.
- When the user wants to change a novel, a translation or the knowledge base, suggest the exact change (chapter, paragraph position, current text and new text, or the entity or fact and its evidence) and tell the user to make it in the matching editor of the app.

## Workflow: review a translated chapter
1. Call `read_novel` with `novelId` and check in `translation` that the chapter is translated into the target language.
2. Call `read_novel_chapter` with `lang` `src` and then with the target language, reading every page of both.
3. Call `read_novel_knowledge` with `lang` set to the target language (or `src` when it has no knowledge base yet) and filter `type` `character` (or other types) to check that names match the knowledge base.
4. Compare paragraph by paragraph: wrong meaning, omissions, inconsistent names and style.
5. Report the problems most serious first, each with the paragraph position, the current text, the suggested text and why. The user applies the changes in the translation editor.
