# Dreamy novel dictionary tools

Read the translation dictionary of a novel, find the names and terms it misses, and propose changes through the `dreamy` MCP server. You propose a change as a diff and the user reviews it on a card in the app; the app writes it only when the user accepts. No tool writes.

A novel has one list of terms with a translation per target language (`VI`, `EN`); the type of a term is shared by both languages, while each language has its own note. An entry with an empty `dst` has no translation in this language yet. When a chapter is translated, the app sends the translator only the entries whose source term appears in that chapter. The knowledge analysis also reads the list to spell names the same way. The user can mark a string as "not a term": it stays out of the dictionary and must not be proposed again.

## Tools

### `read_novel_dictionary`
- Send `novelId` and `lang`. It returns `novelLang` (the source language), the translation `guidelines` of the novel, the allowed `types` and one page of at most 200 `entries` (`src`, `dst`, `type`, `note`). `excluded` is how many strings the user marked as not a term.
- Optional `query` keeps only entries whose source, translation or note contains the text.

### `scan_novel_terms`
- Send `novelId` and `lang`. The app scans every chapter in code, which costs no reading on your side, and returns up to 500 repeated strings that are neither in the dictionary (in any language) nor marked as not a term, the most likely terms first.
- `terms` holds one line per string: `string|count|chapters|quote`. The quote is the source text around one use of the string: the sentence before, the sentence that holds it and the sentence after; `…` marks where a long one was cut. A page holds at most 100 lines.
- The scan does not understand the text: many strings are ordinary words, fragments or two names joined together. You choose the real terms.
- Strings that repeat fewer than 5 times, and names of a single word in a language that puts spaces between words, are not listed.

### `diff_novel_dictionary`
- Send `novelId`, `lang`, a short `summary` for the user, the `entries` to add or replace and the `src` values to `remove`. Removing a term removes it for both languages. An entry whose `src` is already in the dictionary replaces it; send its full `dst`, `type` and `note`.
- It returns `ok`, `errors` (each with the `src` it is about) and `stats` (`added`, `removed`, `changed`). A new entry must appear in the source text exactly as `src` writes it and must not be marked as not a term.
- When `ok` is true, the diff becomes a proposal card for the user, who sees every row on it. The user can mark single new rows as not a term on the card; accepting writes the other changes exactly as you sent them.

## Paging
- `read_novel_dictionary` and `scan_novel_terms` carry `next`. While `next` is not null, call the tool again with `offset` set to `next`.

## Workflow: find terms for the dictionary
1. Load the `dreamy-novel-dictionary` skill and follow it to choose terms and write translations.
2. Call `read_novel_dictionary` to learn the guidelines and the style of the entries the user already approved. Translate the entries whose `dst` is empty too, keeping their type.
3. Call `scan_novel_terms`, reading every page. Do not read chapters to look for terms. Use `search_novel` only when a quote is not enough to decide on a term.
4. Call `diff_novel_dictionary` once with every term you keep. When `ok` is false, fix the `errors` and diff again until `ok` is true.
5. End your turn with a short summary: how many terms of each type you propose, the naming style you followed, and the terms you are unsure about. When `excluded` is not 0, say that you skipped the strings the user marked as not a term. Do not repeat the list of entries; it is on the card.

## Rules
- One proposal per novel and language in a turn: the last valid diff is the proposal.
- You are not told when the user accepts a card or rejects it without a reason. Always call `read_novel_dictionary` again before proposing another change.
- A rejection with a reason comes back as `<action-answer dictionary="…" decision="reject">reason</action-answer>`: nothing was written. Take the reason into account and propose a new diff with every entry that should still be added, not only the ones you corrected.
