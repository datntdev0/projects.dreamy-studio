# Dreamy project lookbook tools

Read the lookbook of a project, change the descriptions of its entries and variants, and add new variants and entries through the `dreamy` MCP server. You propose a change as a diff and the user reviews it on a card in the app; the app writes it only when the user accepts. No tool writes.

The lookbook is the catalogue of reference images of the book: characters, locations and important artifacts. Each entry has a `description` and a list of variants (outfits, looks, states). The descriptions are the visual reference text the images are generated from.

## Tools

### `read_project_lookbook`
- Without `entryId`: list the entries of the project's lookbook (`entryId`, `kind`, `name`, `group` name or null, `variants` count, `described` whether the entry has a description). Optional `kind` (`character`, `location` or `artifact`) keeps only that kind; optional `from` and `to` bound the page of entries. An empty lookbook has `total` 0.
- With `entryId`: read one entry: `kind`, `name`, `kbId` (its id in the knowledge base or null), `group`, `description`, `chapters` it appears in, and `variants` (`variantId`, `name`, `base`, `description`).

### `diff_project_lookbook`
- Change an existing entry: send `projectId`, `entryId`, a short `summary` for the user and what changes:
  - `description`: the new description of the entry; leave it out to keep the current one.
  - `variants`: `{ variantId, description }` for each variant whose description changes; variants left out keep theirs.
  - `newVariants`: `{ name, description }` for each variant to add; the name must be unique in the entry.
- Create a new entry: leave out `entryId` and send `projectId`, `kind` (`character`, `location` or `artifact`), `name`, `description`, a short `summary`, and optionally:
  - `kbId`: the id of the knowledge base entity the entry stands for (read it with `read_novel_knowledge` in the project's text language). One entry per entity.
  - `newVariants`: the variants to add besides the base variant, which the app creates for every new entry.
  - The name must not repeat an entry of the same kind; to change that entry, use its `entryId`.
- It checks the change and compares it with the saved lookbook. It never writes.
- It returns `ok`, `errors` (each with `field` or `variantId` and the `error`; `field` is `newVariants[i]` for the i-th new variant), `stats` (`added`: new descriptions, `changed`: descriptions that change) and `preview`, one short line per new or changed description:
  - `~ [entry id name] text` or `~ [variant id name] text` for a change, `+ [entry id name] text` or `+ [variant new-N name] text` for a new entry or variant, with the start of the text cut to about 60 characters; the full change is on the user's card.
  - `= N unchanged` for runs of descriptions that stay the same.
- A new entry gets its `entryId` in the diff; a new variant gets its `variantId` only when the user accepts the card.
- When `ok` is true, the diff becomes a proposal card for the user. Accepting the card writes exactly what you sent; you do not write anything.

## Descriptions
- Write every description with the `dreamy-lookbook-description` skill: load it before you write and follow its rules.
- When you change an existing description, keep the details the user did not ask to change.
- The base variant has no description of its own: it uses the entry description. To change it, send `description`; sending the base variant in `variants` is an error.
- A description cannot be empty. You cannot rename or remove entries or variants, nor set an entry's group; ask the user to do that in the Lookbook panel.

## Workflow: add an entry
1. Call `read_project_lookbook` without `entryId` and check the entry does not exist yet under the same or another name.
2. Read the facts through the `novel` toolset; with `read_novel_knowledge` find the entity and its `id` for `kbId`.
3. Write the description and the variants, then call `diff_project_lookbook` without `entryId`. Fix the `errors` until `ok` is true.

## Workflow: change an entry
1. Call `read_project_lookbook` without `entryId` to find the entry, then with `entryId` to read it. Read the chapters or the knowledge base through the `novel` toolset when you need facts.
2. Write the new descriptions.
3. Call `diff_project_lookbook`. When `ok` is false, fix the `errors` and diff again until `ok` is true.
4. End your turn and tell the user in a few sentences what the proposals change; the user reviews them on the cards.
5. A rejection with a reason comes back as a message `<action-answer entry="…" decision="reject">reason</action-answer>`: nothing was written. Read the entry again, take the reason into account and propose a new diff.

## Rules
- One proposal per entry in a turn: diff an entry again only to fix it, and the last valid diff is the proposal. A new entry is the same entry while its `kind` and `name` stay the same. You may propose changes to several entries in one turn.
- You are not told when the user accepts a card or rejects it without a reason, so you never know whether an earlier proposal was applied. Always call `read_project_lookbook` for an entry again before proposing another change to it.
- Accepting a card overwrites the descriptions it lists, including changes the user made in the lookbook after the proposal.
