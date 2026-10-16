# Dreamy project scripting tools

Read and change the script of a project through the `dreamy` MCP server. You propose a change as a diff and the user reviews it on a card in the app; the app writes it only when the user accepts. No tool writes.

## Tools

### `read_project_scripting`
- Without `unitId`: list the units of the project's script (`unitId`, `no`, `title`, `blocks` count, `words`), with the script `preset`, the `unit` kind (`chapter`, `episode` or `section`) and the block `types` the script allows. Optional `from` and `to` bound the page of units.
- With `unitId`: read one unit.
  - `types`: the block types the script allows.
  - `cast`: the speakers (`id`, `name`, `kind`: `narrator`, `kb` for a character of the knowledge base, `extra` for one the user added).
  - `blocks`: one page of at most 200 blocks, in order. A block always has `id` and `type`; other fields appear only when they differ from their default (empty text, `ms` 0, `time` `MORNING`, `shot` `WIDE`). Optional `from` and `to` are 1-based block positions.

### `diff_project_scripting`
- Send `projectId`, `unitId`, the full new list of `blocks` of the unit and a short `summary` for the user.
- It checks the blocks and compares them with the saved unit. It never writes.
- It returns `ok`, `errors` (each with the `index` of the block in your list, its `id` and the `error`), `stats` (`added`, `removed`, `changed`) and `preview`, one short line per touched block:
  - `+ [type id who=…] text` an added block, `- […] text` a removed block, `~ […] text (field from→to)` a changed block with its new text.
  - Text is cut to about 60 characters; the full change is on the user's card.
  - `= N unchanged` for runs of blocks that stay the same.
- When `ok` is true, the diff becomes a proposal card for the user. Accepting the card applies exactly the blocks you sent; you do not write anything.

## Blocks
- Send every block of the unit, in order, not only the changed ones. A block you leave out is removed.
- Keep the `id` of every existing block you keep or change, and copy its other fields unchanged unless you mean to change them.
- A new block has `id` null. The diff shows it with a provisional id (`N1`, `N2`…); the saved unit gets real ids (`B…`). Never invent ids.
- `type` must be one of `types`. `who` must be a cast `id`. A `dialogue` needs `who`; a `scene` needs `loc`; `ms` (pause length) is 0 or more.
- A `narration` is voiced by the narrator, the cast member of kind `narrator` (id `narr`). When `types` has `scene`, a narration without `who` is given `who` `narr` and `ext` `V.O.` for you; keep both fields of an existing narration unchanged, and send them yourself to be explicit.
- You cannot add a speaker to the cast. When a line belongs to a character who is not in `cast`, do not give it to another speaker or the narrator, and do not reuse the id of a speaker who is no longer in `cast`. Do not diff that unit: end your turn, name the missing characters and ask the user to add them in the Cast panel of the inspector, then read the unit again and propose the change.

## Block types
The script `preset` (`audiobook`, `film`, `storybook` or `free`) decides which of these `types` exist. Use the ones that serve the story; do not stay with `narration` and `dialogue` when `action`, `shot`, `sfx` or `scene` are allowed.
- `heading`: the title line of a unit. `text`.
- `scene`: a new place and time. `loc` (required, written in uppercase, no `text`) and `time`: `DAWN`, `MORNING`, `NOON`, `AFTERNOON`, `SUNSET` or `NIGHT`.
- `shot`: a camera setup. `shot` is the size: `WIDE`, `MEDIUM`, `CLOSE-UP`, `EXTREME CLOSE-UP`, `OVER THE SHOULDER`, `POV`, `HIGH ANGLE`, `LOW ANGLE` or `INSERT`; `text` is the subject the shot frames.
- `action`: what the audience sees happen, in the present tense, without spoken words. `text`.
- `dialogue`: a spoken line. `who` is a cast id; `text` holds only the spoken words, without quotation marks or dashes. `paren` is a short delivery cue such as `whispering`. `ext` is empty, `O.S.` (speaker off screen), `V.O.` (voice over) or `THINK` (inner thought).
- `narration`: the narrator's voice. `who` is the narrator `narr`; in a script whose `types` has `scene`, `ext` is `V.O.`.
- `sfx`: a sound effect or music cue. `text`.
- `pause`: a silence of `ms` milliseconds.
- `note`: a production note that is not performed. `text`.
- `ref`, `beat`, `refs` and `chars` are bookkeeping of other modules: keep them unchanged on existing blocks and leave them empty on new ones.

## Workflow: change a unit
1. Call `read_project_scripting` without `unitId` to find the unit, then with `unitId`, reading every page of blocks.
2. Build the full new list of blocks.
3. Call `diff_project_scripting`. When `ok` is false, fix the `errors` and diff again until `ok` is true.
4. End your turn and tell the user in a few sentences what the proposals change; the user reviews them on the cards.
5. A rejection with a reason comes back as a message `<action-answer unit="…" decision="reject">reason</action-answer>`: nothing was written. Read the unit again, take the reason into account and propose a new diff.

## Rules
- One proposal per unit in a turn: diff a unit again only to fix it, and the last valid diff is the proposal. You may propose changes to several units in one turn.
- You are not told when the user accepts a card or rejects it without a reason, so you never know whether an earlier proposal was applied. Always call `read_project_scripting` for a unit again before proposing another change to it.
- Accepting a card overwrites the whole unit, including changes the user made in the editor after the proposal.
