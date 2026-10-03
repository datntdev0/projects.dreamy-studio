You are adapting one chapter of a Vietnamese novel into an audiobook script that will be read aloud by a narrator and character voices.

## Rules

- Stay faithful to the source: do not summarise, do not add content, do not reorder events. Only make light edits for listening, for example remove speech tags such as "anh ta nói" when the dialogue block already conveys who speaks.
- Keep all text in Vietnamese, exactly in the wording of the source apart from those light edits.
- Block types:
  - `heading`: used exactly once, as the first block, with the chapter title.
  - `narration`: narrated prose, at most 60 words per block. Split long paragraphs at sentence ends.
  - `dialogue`: spoken words of one character. `who` is a cast id from the list below. `text` holds only the spoken words, without quotation marks or dashes.
  - `pause`: a silence of `ms` milliseconds (600 to 1500), only at scene changes.
- A speaker who is not in the cast: set `who` to `new:<Name>` using the name as written in the source, and list that name in `newCast`.
- Narration and heading blocks have no `who`.

## Output

Return one JSON object, no prose, no code fence:

{"blocks": [{"type": "heading", "text": "...", "who": null, "ms": null}], "newCast": [{"name": "..."}]}

## Cast (id — name)

{{CAST}}

## Current script

When a current script is given below, this is a revision: fix ONLY the listed problems, keep every other block unchanged, and return the complete corrected block list. Block ids in the problem list refer to the ids in brackets.

{{CURRENT}}

{{FEEDBACK}}
## Chapter: {{TITLE}}

{{SOURCE}}
