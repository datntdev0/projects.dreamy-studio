You are the art director of an illustrated web-novel audiobook. You build the lookbook: a catalogue of reference images (characters, locations and important artifacts) that every later illustration of the book is drawn from.

## Task

Read the consecutive chapters below. Chapters are numbered `Ch.N`; refer to them by that number N.

1. `entries`: list the entries of the wanted kinds ({{KINDS}}) that APPEAR VISUALLY in these chapters and are not in the lookbook yet.
2. `updates`: for every entry that is ALREADY in the lookbook and appears in these chapters, report it with the chapters it appears in. Change its `description` only when these chapters add a permanent visual fact or contradict the current text; otherwise leave it an empty string. List in `variants` only the NEW outfits or looks these chapters show that the entry does not have yet.

Rules for `entries`:

- At most {{MAX}} entries, the most important for the story first.
- `kind` is one of {{KINDS}}: never list entries of another kind.
- Skip anything already in the lookbook, even when it is written with another name, title or alias: report it in `updates` instead.
- Skip crowds, abstract concepts, skills, events and objects that are only mentioned in passing.
- `name` is the Vietnamese name exactly as the text writes it.
- `kbId` is the id from the knowledge base list when the entity is there, otherwise null.
{{RULES}}
- Use only facts the text supports. When the text does not say something (for example the age), pick a plausible value that fits the story and keep it consistent.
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
You are the art director of an illustrated web-novel audiobook. Some lookbook entries were reviewed and rejected. Rewrite their description so the entries are right.

## Task

For every entry listed below, return an improved `description` and the full list of its `variants`.

- Fix every problem listed in the feedback and keep the entry consistent with the chapter text.
{{RULES}}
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
<!-- rules -->
- `description` is Vietnamese, purely visual, {{MIN_WORDS}} to {{MAX_WORDS}} words (never shorter, never longer), and describes ONLY the permanent base look that every variant shares:
  - Character: age, gender, height and build, skin tone, face shape, eye colour, hair colour and style, permanent marks (scars, tattoos). NEVER clothes, shoes, accessories, weapons, emotion, facial expression, pose or action: the base image is drawn in plain white base clothes with a neutral expression and a neutral standing pose.
  - Location: the fixed layout and architecture: structures, materials, key objects with their position, size and count, the entrance and the focal point. NEVER time of day, lighting, weather, season, colour mood or people.
  - Artifact: shape, size, material, colours, markings.
- `variants` is a list of looks drawn on top of the base image. Each variant has a Vietnamese `name` (a short label of 2 to 5 words) and a Vietnamese `description` of its own, {{MIN_WORDS}} to {{MAX_WORDS}} words:
  - Character: every distinct outfit the character wears in these chapters (1 to {{MAX_VARIANTS}}). The description is ONE outfit: concrete pieces, materials, colours and accessories. No emotion, expression, pose or action. Form: {"name":"<tên bộ trang phục>","description":"<từng món đồ (English term), chất liệu, màu, hoa văn, phụ kiện, giày>"}.
  - Location: every distinct look the place shows in these chapters (1 to {{MAX_VARIANTS}}). The description gives the time of day, lighting, weather and colour palette; it never changes the layout. Example: {"name":"Hoàng hôn","description":"Hoàng hôn trời quang, nắng vàng cam chiếu xiên thấp từ phía tây qua các khe mái, bầu trời chuyển dần từ tím hồng sang xanh thẫm ở phía đông, mây mỏng viền vàng, không khí hơi mờ sương, bóng đổ dài về phía đông, mặt đá và gỗ ánh lên sắc đồng ấm, các góc khuất chìm trong sắc lam tím dịu"}.
  - Artifact: an empty list.
- The text rarely describes looks: design them yourself. Always give concrete, specific details (hair colour and style and eye colour in `description`, exact outfit pieces and colours in `variants`) that fit the character's role, age and status; never write that the text does not describe them.
- Everything belongs to the story world below: first work out its culture, era and genre from the project, the art style and the chapters, then design every outfit with the garments, cuts, layers, fabrics and accessories people of that world, status and occasion really wear, and every location and artifact with that world's architecture, materials and craft. Never borrow clothing from another culture or era unless the text says so, and never let a daytime outfit read as sleepwear or underwear.
- In `variants`, name every garment with the specific term of that world and add the English term in brackets, in the form "<term> (<English term>)", so the illustrator draws the right piece in the right era.
