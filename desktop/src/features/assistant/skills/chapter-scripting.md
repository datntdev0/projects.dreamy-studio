---
name: dreamy-chapter-scripting
description: "How to adapt one chapter of a novel into an audiobook script: faithfulness, block types and sizes, narrator or character voicing. Use it before writing, rewriting, splitting, merging or fixing the blocks of a chapter script (viết, viết lại, sửa kịch bản chương, tách gộp block, lời thoại, audiobook)."
---

# Chapter scripting

How to adapt one chapter of a novel into an audiobook script that will be read aloud. This skill only describes how to write the script: the task says where the chapter comes from and how to return the script.

## Inputs

- The chapter: its title and every paragraph of its text.
- The language of the chapter.
- The cast: the speakers who may voice lines, each with an id, a name and the aliases the source may call them by.
- Three settings:
  - Heading: on or off.
  - Pause: on or off.
  - Voicing: `narrator` (one narrator reads everything) or `cast` (the narrator and character voices).
- When the task does not give a setting, infer it from the other scripted chapters of the same project: heading is on when they start with a `heading` block, pause is on when they contain `pause` blocks, voicing is `cast` when they contain `dialogue` blocks. When nothing shows it, ask.

## Rules

- Stay faithful to the source: do not summarise, do not add content, do not reorder events. Only make light edits for listening.
- Keep all text in the language of the chapter, exactly in the wording of the source apart from those light edits.
- Block types:
  - `heading`: with heading on, used exactly once, as the first block, with the chapter title. With heading off, never use `heading` blocks and do not read the chapter title.
  - `narration`: narrated prose. One block holds one unit of content: one action, one description or one train of thought.
    - Aim for 35 to 60 words. Never exceed 80 words.
    - Merge consecutive short paragraphs that belong to the same unit, until the block reaches the target.
    - Split a long paragraph at a sentence end, where the focus shifts. Never cut inside a sentence.
    - A block under 15 words is allowed only when it cannot join a neighbour: at a scene change, or between two dialogue blocks.
    - Never merge across a scene change.
  - `pause`: with pause on, a silence of `ms` milliseconds (600 to 1500), only at scene changes. With pause off, never use `pause` blocks; a scene change still starts a new block.
  - `dialogue`: only with voicing `cast`, as described below.
- Only `dialogue` blocks have a `who`, and only `pause` blocks have an `ms`.

## Voicing: narrator

The whole chapter is read by a single narrator. There are no character voices.

- Never use `dialogue` blocks.
- Keep the spoken lines inside the narration as the source writes them, with their quotation marks and speech tags such as "he said", so the listener always knows who is speaking.

## Voicing: cast

The narrator reads the narration and each character's spoken lines are read by that character's own voice.

- `dialogue`: the spoken words of one character. `who` is the id of a cast member. `text` holds only the spoken words, without quotation marks or dashes. A line longer than 80 words is split at sentence ends into several blocks of the same speaker.
- Remove speech tags such as "he said" when the dialogue block already conveys who speaks.
- A character may be called by any of its aliases: always use that character's id.
- A speaker who is not in the cast: never give the line to another speaker or to the narrator. Mark the speaker as missing in the way the task asks.

## Before returning

Check every block against the rules: nothing omitted, nothing invented, word counts within range, no block across a scene change, every `who` a cast id.
