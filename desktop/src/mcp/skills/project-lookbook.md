# Dreamy project lookbook tools

Read the lookbook of a project and change the descriptions of its entries and variants through the `dreamy` MCP server. You propose a change as a diff and the user reviews it on a card in the app; the app writes it only when the user accepts. No tool writes.

The lookbook is the catalogue of reference images of the book: characters, locations and important artifacts. Each entry has a `description` and a list of variants (outfits, looks, states). The descriptions are the visual reference text the images are generated from.

## Tools

### `read_project_lookbook`
- Without `entryId`: list the entries of the project's lookbook (`entryId`, `kind`, `name`, `group` name or null, `variants` count, `described` whether the entry has a description). Optional `kind` (`character`, `location` or `artifact`) keeps only that kind; optional `from` and `to` bound the page of entries. An empty lookbook has `total` 0.
- With `entryId`: read one entry: `kind`, `name`, `kbId` (its id in the knowledge base or null), `group`, `description`, `chapters` it appears in, and `variants` (`variantId`, `name`, `base`, `description`).

### `diff_project_lookbook`
- Send `projectId`, `entryId`, a short `summary` for the user and what changes:
  - `description`: the new description of the entry; leave it out to keep the current one.
  - `variants`: `{ variantId, description }` for each variant whose description changes; variants left out keep theirs.
- It checks the change and compares it with the saved entry. It never writes.
- It returns `ok`, `errors` (each with `field` or `variantId` and the `error`), `stats` (`changed`: the number of descriptions that change) and `preview`, one short line per changed description:
  - `~ [entry id name] text` or `~ [variant id name] text` with the start of the new text, cut to about 60 characters; the full change is on the user's card.
  - `= N unchanged` for runs of descriptions that stay the same.
- When `ok` is true, the diff becomes a proposal card for the user. Accepting the card writes exactly the descriptions you sent; you do not write anything.

## Descriptions
- Write in the language of the book, the same language as the current descriptions.
- Describe only what can be seen and stays true: build, face, hair, clothing, colours, materials, shapes, light, atmosphere. Leave out story events, feelings and names of other entries.
- Use only facts the chapters support; when the text does not say something, keep what the current description says.
- The base variant has no description of its own: it uses the entry description. To change it, send `description`; sending the base variant in `variants` is an error.
- A variant description describes only how the variant differs from the entry (the outfit, the look, the state).
- A description cannot be empty. You cannot add, rename or remove entries or variants; ask the user to do that in the Lookbook panel.

## Workflow: change an entry
1. Call `read_project_lookbook` without `entryId` to find the entry, then with `entryId` to read it. Read the chapters or the knowledge base through the `novel` toolset when you need facts.
2. Write the new descriptions.
3. Call `diff_project_lookbook`. When `ok` is false, fix the `errors` and diff again until `ok` is true.
4. End your turn and tell the user in a few sentences what the proposals change; the user reviews them on the cards.
5. A rejection with a reason comes back as a message `<action-answer entry="…" decision="reject">reason</action-answer>`: nothing was written. Read the entry again, take the reason into account and propose a new diff.

## Rules
- One proposal per entry in a turn: diff an entry again only to fix it, and the last valid diff is the proposal. You may propose changes to several entries in one turn.
- You are not told when the user accepts a card or rejects it without a reason, so you never know whether an earlier proposal was applied. Always call `read_project_lookbook` for an entry again before proposing another change to it.
- Accepting a card overwrites the descriptions it lists, including changes the user made in the lookbook after the proposal.
