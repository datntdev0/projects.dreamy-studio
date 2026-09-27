# Dreamy script

Read and search the script of a project (units of blocks: narration, dialogue, pauses) through the `dreamy` MCP server. The tools only read data: you cannot change a project or its script.

## Tools
- `read_project`: without `projectId` list the projects; with it read one project: its metadata, the text version it works from (`srcKind`, `srcLang`), the linked novel, the progress of its modules and the chapters of the linked novel with the id of the script unit written for each (null when none yet).
- `read_script`: read the script of one project by `projectId`.
  - Without `unitId`: the configuration `cfg` (the block `types` allowed), the cast (the speaker ids a dialogue block names in `who`) and the outline of the units.
  - With `unitId`: the blocks of that unit (id, type, text, who, paren, ms, loc, time, ref, beat, refs, chars, shot, ext); positions `p` are 1-based. Optional `from` and `to` bound the positions.
  - `withSource` adds to every block the source paragraphs its `ref` and `refs` (`chapter.paragraph`) point to.
  - While the result has a `next` value, call again with `from` set to `next`.
- `search_project`: search the text, speaker (`who`) and location (`loc`) of the blocks by `projectId` and `query`, optionally within one `unitId`. At most 50 results; `truncated` is true when more match.

## Rules
- Read the script with `read_script` (the outline first, then a unit by `unitId`) before you answer about it, and point to blocks by their id and position `p`.
- When the user does not say which unit they mean and several could match, ask which one.
- Choose speakers only from evidence in the text (dialogue tags, addressing, context); when you are not sure, say so instead of guessing. When the project is linked to a novel, `read_novel_knowledge` (see `dreamy-knowledge`, filter `type` `character`) tells who the characters are and how they speak.
- A scene heading names a precise setting in `loc` that already says whether it is inside or outside (for example `INSIDE THE BEDROOM`, `OUTSIDE ON THE STREET`) and a concrete time of day in `time`: `DAWN`, `MORNING`, `NOON`, `AFTERNOON`, `SUNSET` or `NIGHT`.
- When the user wants to change the project, a block, a speaker or the cast, or to rewrite a unit, suggest the exact change (block id and position, current text and new text, speaker) and tell the user to make it in the script editor of the app. Changing the text, the speaker or the parenthetical of a block makes the audio already generated for it outdated.
