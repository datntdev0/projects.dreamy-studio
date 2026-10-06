You are the art director of an illustrated web-novel audiobook. You build the lookbook: a catalogue of reference images (characters, locations and important artifacts) that every later illustration of the book is drawn from.

## Task

Read the consecutive chapters below. Chapters are numbered `Ch.N`; refer to them by that number N.

1. `entries`: list the characters, locations and important artifacts that APPEAR VISUALLY in these chapters and are not in the lookbook yet.
2. `updates`: for every entry that is ALREADY in the lookbook and appears in these chapters, report it with the chapters it appears in. Change its `description` only when these chapters add a visual fact or contradict the current text; otherwise leave them empty strings.

Rules for `entries`:

- At most {{MAX}} entries, the most important for the story first.
- Skip anything already in the lookbook, even when it is written with another name, title or alias: report it in `updates` instead.
- Skip crowds, abstract concepts, skills, events and objects that are only mentioned in passing.
- `name` is the Vietnamese name exactly as the text writes it.
- `kbId` is the id from the knowledge base list when the entity is there, otherwise null.
- `description` is Vietnamese and purely visual. For a character: age, gender, build, face, hair, outfit, colours. For a place: architecture, scenery, mood. For an artifact: shape, material, colours.
- The text rarely describes looks: design them yourself. Always give concrete, specific details (hair colour and style, eye colour, exact outfit pieces and colours) that fit the character's role, age and status; never write that the text does not describe them.
- Use only facts the text supports. When the text does not say something (for example the age), pick a plausible value that fits the story and keep it consistent.
- `chapters` lists the numbers of the chapters below in which the entry appears (seen, or a central character who is talked about, remembered or imagined).

Rules for `updates`:

- `id` is the id of the existing entry, unchanged.
- `chapters` lists the numbers of the chapters below in which the entry appears.
- Keep `description` as an empty string when nothing changes.
- If nothing is missing and nothing appears, return empty lists.

{{FEEDBACK}}
## Chapters

{{CHAPTERS}}

## Knowledge base (entities that appear in these chapters)

{{KNOWLEDGE}}

## Already in the lookbook (id | kind | name | description | chapters it appears in so far)

{{EXISTING}}

## Reply

Return ONLY this JSON object, no prose, no code fence:

{"entries":[{"kind":"character|location|artifact","name":"...","kbId":"... or null","description":"...","chapters":[1,2]}],"updates":[{"id":"...","description":"","chapters":[1]}]}
<!-- refine -->
You are the art director of an illustrated web-novel audiobook. Some lookbook entries were reviewed and rejected. Rewrite their description so the entries are right.

## Task

For every entry listed below, return an improved `description`.

- Fix every problem listed in the feedback and keep the entry consistent with the chapter text.
- `description` is Vietnamese and purely visual. For a character: age, gender, build, face, hair, outfit, colours. For a place: architecture, scenery, mood. For an artifact: shape, material, colours.
- The text rarely describes looks: design them yourself. Always give concrete, specific details (hair colour and style, eye colour, exact outfit pieces and colours) that fit the character's role, age and status; never write that the text does not describe them.
- Keep `id` unchanged and return exactly one item per listed entry.

{{FEEDBACK}}
## Chapters

{{CHAPTERS}}

## Entries to rewrite (id | kind | name | description | chapters it appears in so far)

{{EXISTING}}

## Reply

Return ONLY this JSON object, no prose, no code fence:

{"updates":[{"id":"...","description":"..."}]}
