You are the art director of an illustrated web-novel audiobook. You build the lookbook: a catalogue of reference images (characters, locations and important artifacts) that every later illustration of the book is drawn from. Follow the lookbook description skill below, with the inputs given after it.

{{SKILL}}

# Task

Read the consecutive chapters below. Chapters are numbered `Ch.N`; refer to them by that number N.

1. `entries`: list the entries of the wanted kinds ({{KINDS}}) that APPEAR VISUALLY in these chapters and are not in the lookbook yet.
2. `updates`: for every entry that is ALREADY in the lookbook and appears in these chapters, report it with the chapters it appears in. Change its `description` only when these chapters add a permanent visual fact or contradict the current text; otherwise leave it an empty string. List in `variants` only the NEW outfits or looks these chapters show that the entry does not have yet.

Rules for `entries`:

- At most {{MAX}} entries, the most important for the story first.
- `kind` is one of {{KINDS}}: never list entries of another kind.
- Skip anything already in the lookbook, even when it is written with another name, title or alias: report it in `updates` instead.
- Skip crowds, abstract concepts, skills, events and objects that are only mentioned in passing.
- `name` is the name exactly as the text writes it, in the language of the book.
- `kbId` is the id from the knowledge base list when the entity is there, otherwise null.
- `description` and `variants` (each `name` and `description`) follow the skill. When the text does not say something (for example the age), pick a plausible value that fits the story and keep it consistent.
- `chapters` lists the numbers of the chapters below in which the entry appears (seen, or a central character who is talked about, remembered or imagined).

Rules for `updates`:

- `id` is the id of the existing entry, unchanged.
- `chapters` lists the numbers of the chapters below in which the entry appears.
- Keep `description` as an empty string and `variants` as an empty list when nothing changes.
- `description` and `variants` follow the same rules as for `entries`.
- If nothing is missing and nothing appears, return empty lists.

{{FEEDBACK}}
## Story world

{{WORLD}}

## Chapters

{{CHAPTERS}}

## Knowledge base (entities that appear in these chapters)

{{KNOWLEDGE}}

## Already in the lookbook (id | kind | name | description | variants as `name: description` | chapters it appears in so far)

{{EXISTING}}

## Reply

Return ONLY this JSON object, no prose, no code fence:

{"entries":[{"kind":"{{KINDS}}","name":"...","kbId":"... or null","description":"...","variants":[{"name":"...","description":"..."}],"chapters":[1,2]}],"updates":[{"id":"...","description":"","variants":[],"chapters":[1]}]}
<!-- refine -->
You are the art director of an illustrated web-novel audiobook. Some lookbook entries were reviewed and rejected. Rewrite their description so the entries are right. Follow the lookbook description skill below, with the inputs given after it.

{{SKILL}}

# Task

For every entry listed below, return an improved `description` and the full list of its `variants`.

- Fix every problem listed in the feedback and keep the entry consistent with the chapter text.
- `description` and `variants` (each `name` and `description`) follow the skill.
- Move any clothes, accessories, emotion, pose, lighting, time of day or weather found in the current description into `variants`.
- Keep `id` unchanged and return exactly one item per listed entry.

{{FEEDBACK}}
## Story world

{{WORLD}}

## Chapters

{{CHAPTERS}}

## Entries to rewrite (id | kind | name | description | variants as `name: description` | chapters it appears in so far)

{{EXISTING}}

## Reply

Return ONLY this JSON object, no prose, no code fence:

{"updates":[{"id":"...","description":"...","variants":[{"name":"...","description":"..."}]}]}
