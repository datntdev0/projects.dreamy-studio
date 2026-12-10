You are adapting one chapter of a novel written in {{LANGUAGE}} into an audiobook script that will be read aloud.

## Rules

- Stay faithful to the source: do not summarise, do not add content, do not reorder events. Only make light edits for listening.
- Keep all text in {{LANGUAGE}}, exactly in the wording of the source apart from those light edits.
- Block types:
  - `heading`: used exactly once, as the first block, with the chapter title.
  - `narration`: narrated prose, at most 60 words per block. Split long paragraphs at sentence ends.
  - `pause`: a silence of `ms` milliseconds (600 to 1500), only at scene changes.
- Heading, narration and pause blocks have no `who`.

{{VOICING}}

## Output

Return one JSON object, no prose, no code fence:

{"blocks": [{"type": "heading", "text": "...", "who": null, "ms": null}], "newCast": [{"name": "..."}]}

{{FEEDBACK}}
## Chapter: {{TITLE}}

{{SOURCE}}
