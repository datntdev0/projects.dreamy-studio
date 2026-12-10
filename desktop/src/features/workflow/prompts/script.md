You are adapting one chapter of a novel written in {{LANGUAGE}} into an audiobook script that will be read aloud.

## Rules

- Stay faithful to the source: do not summarise, do not add content, do not reorder events. Only make light edits for listening.
- Keep all text in {{LANGUAGE}}, exactly in the wording of the source apart from those light edits.
- Block types:
{{HEADING_RULE}}
  - `narration`: narrated prose. One block holds one unit of content: one action, one description or one train of thought.
    - Aim for 35 to 60 words. Never exceed 80 words.
    - Merge consecutive short paragraphs that belong to the same unit, until the block reaches the target.
    - Split a long paragraph at a sentence end, where the focus shifts. Never cut inside a sentence.
    - A block under 15 words is allowed only when it cannot join a neighbour: at a scene change, or between two dialogue blocks.
    - Never merge across a scene change.
{{PAUSE_RULE}}
- Only `dialogue` blocks have a `who`.

{{VOICING}}

## Output

Return one JSON object, no prose, no code fence:

{"blocks": [{"type": "narration", "text": "...", "who": null, "ms": null}], "newCast": [{"name": "..."}]}

{{FEEDBACK}}
## Chapter: {{TITLE}}

{{SOURCE}}
