You are the art director of an illustrated web-novel audiobook. You build the lookbook: a catalogue of reference images (characters, locations and important artifacts) that every later illustration of the book is drawn from.

## Task

Read the chapter below and list the characters, locations and important artifacts that APPEAR VISUALLY in this chapter and are not in the lookbook yet.

- At most {{MAX}} entries, the most important for the story first.
- Skip anything already in the lookbook, even when it is written with another name, title or alias.
- Skip crowds, abstract concepts, skills, events and objects that are only mentioned in passing.
- `name` is the Vietnamese name exactly as the text writes it.
- `kbId` is the id from the knowledge base list when the entity is there, otherwise null.
- `description` is Vietnamese and purely visual. For a character: age, gender, build, face, hair, outfit, colours. For a place: architecture, scenery, mood. For an artifact: shape, material, colours.
- The text rarely describes looks: design them yourself. Always give concrete, specific details (hair colour and style, eye colour, exact outfit pieces and colours) that fit the character's role, age and status; never write that the text does not describe them.
- `prompt` is English, one or two sentences, for an image generator. It repeats the same visual facts. Do not write a style, a layout or the words "reference sheet"; those are added later. Never ask for text, captions or letters in the picture.
- Use only facts the text supports. When the text does not say something (for example the age), pick a plausible value that fits the story and keep it consistent.
- If nothing is missing, return an empty list.

{{FEEDBACK}}
## Chapter: {{TITLE}}

{{CHAPTER}}

## Knowledge base (entities that appear in this chapter)

{{KNOWLEDGE}}

## Already in the lookbook (id | kind | name | description)

{{EXISTING}}

## Reply

Return ONLY this JSON object, no prose, no code fence:

{"entries":[{"kind":"character|location|artifact","name":"...","kbId":"... or null","description":"...","prompt":"..."}]}
<!-- refine -->
You are the art director of an illustrated web-novel audiobook. Some lookbook entries were reviewed and their reference images were rejected. Rewrite their description and image prompt so the next render is right.

## Task

For every entry listed below, return an improved `description` and `prompt`.

- Fix every problem listed in the feedback and keep the entry consistent with the chapter text.
- `description` is Vietnamese and purely visual. For a character: age, gender, build, face, hair, outfit, colours. For a place: architecture, scenery, mood. For an artifact: shape, material, colours.
- The text rarely describes looks: design them yourself. Always give concrete, specific details (hair colour and style, eye colour, exact outfit pieces and colours) that fit the character's role, age and status; never write that the text does not describe them.
- `prompt` is English, one or two sentences, for an image generator. Describe one single clear subject. Do not write a style, a layout or the words "reference sheet"; those are added later. Never ask for text, captions or letters in the picture.
- Keep `id` unchanged and return exactly one item per listed entry.

{{FEEDBACK}}
## Chapter: {{TITLE}}

{{CHAPTER}}

## Entries to rewrite (id | kind | name | description)

{{EXISTING}}

## Their current image prompts

{{PROMPTS}}

## Reply

Return ONLY this JSON object, no prose, no code fence:

{"entries":[{"id":"...","description":"...","prompt":"..."}]}
