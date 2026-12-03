# Dreamy translation

Read the translation of a novel, and its translation dictionary, through the `dreamy` MCP server. The tools only read data: you cannot change the translation or the dictionary.

## The translation dictionary
The translation dictionary (glossary, "từ điển", terms, names) belongs to the translation, not to the knowledge base (see `dreamy-knowledge`).
- Read it with `read_translation` and `part` `guide`.
- An entry has `src`, `dst`, `type` (one of `name`, `place`, `org`, `title`, `term`) and an optional `note`.

## Tools
- `read_translation`: read the translation of one novel by `novelId` and `target` (`VI` or `EN`).
  - `part` `text` (default) with `chapter` returns the paragraphs of that chapter next to their source; it fails when the chapter has no translation yet. Optional `from` and `to` bound the paragraph positions. While the result has a `next` value, call again with `from` set to `next`.
  - `part` `guide` returns the translation guidelines, the dictionary entries (`id`, `src`, `dst`, `type`, `note`) and the open consistency warnings.

## Rules
- Read the guide and the chapter text before you answer about them, and point to paragraphs by their position `p`.
- When the user wants to change a passage or the dictionary, suggest the exact change (paragraph position, current text and new text, or the dictionary entry with `src`, `dst` and `type`) and tell the user to make it in the translation editor of the app.

## Workflow: review a chapter
The caller gives the inputs: `novelId`, `target` and the chapter number.
1. Call `read_translation` with `novelId`, `target` and `part` `guide` to learn the translation guidelines, the dictionary and the open consistency warnings.
2. Call `read_translation` with `novelId`, `target` and `chapter` and read every page: while the result has a `next` value, call it again with `from` set to `next`.
3. Call `read_novel_knowledge` (see `dreamy-knowledge`) for `novelId` with `lang` `src` and check that the names of personas and locations in the translation match the knowledge and the dictionary.
4. Check dictionary consistency, wrong meaning, omissions (source text left out of the translation) and style against the guidelines.
5. Report the problems in the user's language, most serious first. For each one give the paragraph position, the kind of problem, the current text, the suggested text and why. List the dictionary entries worth adding with `src`, `dst` and `type`.
6. End with a summary of two or three sentences: what you checked and the main problems found. The user applies the changes in the translation editor.
