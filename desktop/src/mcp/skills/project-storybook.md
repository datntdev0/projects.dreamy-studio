# Dreamy project storybook tools

Read the storybook of a project and propose new beat sheets through the `dreamy` MCP server. You propose a change as a diff and the user reviews it on a card in the app; the app writes it only when the user accepts. No tool writes and no tool draws pictures.

The storybook illustrates the finished audio of each unit of the script. The voiced blocks of a unit are cut into beats; each beat is a run of consecutive blocks with one picture that stays on screen while those blocks are heard. A beat has a `shot`, the lookbook `characters` and `location` it shows, the lookbook `variants` they appear in, and an English `prompt` the picture is drawn from.

## Tools

### `read_project_storybook`
- Without `unitId`: list the units of the project's storybook (`unitId`, `no`, `title`, `blocks` voiced blocks, `seconds` of audio, `beats` count, `pictures` count). A unit with 0 `blocks` has no finished audio yet and cannot have beats. Optional `from` and `to` bound the page of units.
- With `unitId`: read one unit:
  - `beatSeconds`: the target length of a beat, in seconds; `seconds`: the length of the audio.
  - `blocks`: one page of at most 200 voiced blocks, in order: `id`, `start` and `end` in seconds, `type`, `who` (the speaker name) and `text`. Optional `from` and `to` are 1-based block positions; `next` is the position of the next page or null.
  - `beats`: the saved beat sheet: `no`, `from`, `to`, `start`, `end`, `shot`, `characters`, `location`, `variants`, `prompt` and `picture` (whether the beat has a picture).
  - `lookbook`: the entries a beat may show (`id`, `kind`, `name`) with their `variants` (`id`, `name`, `base`, the start of the `description`).

### `diff_project_storybook`
- Send `projectId`, `unitId`, the full new list of `beats` of the unit and a short `summary` for the user. Each beat has `from`, `to`, `shot`, `characters`, `location` (or null), `variants` and `prompt`.
- It checks the beats and compares them with the saved beat sheet. It never writes.
- It returns `ok`, `errors` (each with the `index` of the beat in your list, counted from 0, when the error is about one beat, and the `error`), `stats` (`added`, `removed`, `changed`) and `preview`, one short line per touched beat:
  - `+ [beat N from–to shot · characters] prompt` a new beat, `- […] prompt` a removed beat, `~ […] prompt (field from→to)` a changed beat with its new prompt.
  - The prompt is cut to about 60 characters; the full change is on the user's card.
  - `= N unchanged` for runs of beats that stay the same.
- When `ok` is true, the diff becomes a proposal card for the user. Accepting the card writes exactly the beats you sent; you do not write anything.

## Beats
- Write the beats with the `dreamy-storybook-beats` skill: load it before you write and follow its rules.
- Send every beat of the unit, in order, not only the changed ones. A beat you leave out is removed.
- The beats cover every voiced block once, in order: the first beat starts at the first block, each beat starts at the block right after the previous one ends, and the last beat ends at the last block.
- `shot` is one of `wide`, `medium`, `close`, `extreme-close`, `over-shoulder`. `characters` holds at most 3 lookbook ids of kind `character`; `location` is a lookbook id of kind `location` or null.
- `variants` maps the id of a character or of the location to one of its variant ids. Every character in `characters` needs an outfit variant (a variant whose `base` is false) in `variants`: the base variant is rejected, and so is a character left out of `variants` or one with no outfit variant yet. A location left out of `variants` appears in its base variant.
- A beat is matched with the saved beat of the same `from` and `to`. It keeps its picture when its `from` and `to` stay the same, even when its prompt changes; a beat with a new range starts without a picture, and the picture of a removed beat is lost. Keep the range of every beat you do not need to regroup.
- You cannot add a lookbook entry or variant here. When a beat needs one that is missing, propose it with the `project-lookbook` toolset first, or ask the user to add it, then read the unit again.

## Workflow: change the beats of a unit
1. Call `read_project_storybook` without `unitId` to find the unit, then with `unitId`, reading every page of blocks.
2. Build the full new list of beats.
3. Call `diff_project_storybook`. When `ok` is false, fix the `errors` and diff again until `ok` is true.
4. End your turn and tell the user in a few sentences what the proposals change; the user reviews them on the cards and draws the pictures in the Storybook panel.
5. A rejection with a reason comes back as a message `<action-answer storybook="…" decision="reject">reason</action-answer>`: nothing was written. Read the unit again, take the reason into account and propose a new diff.

## Rules
- One proposal per unit in a turn: diff a unit again only to fix it, and the last valid diff is the proposal. You may propose changes to several units in one turn.
- You are not told when the user accepts a card or rejects it without a reason, so you never know whether an earlier proposal was applied. Always call `read_project_storybook` for a unit again before proposing another change to it.
- Accepting a card overwrites the whole beat sheet of the unit, including changes the user made in the Storybook panel after the proposal.
