## Voicing: narrator and character voices

The narrator reads the narration and each character's spoken lines are read by that character's own voice.

- `dialogue`: the spoken words of one character. `who` is a cast id from the list below. `text` holds only the spoken words, without quotation marks or dashes. A line longer than 80 words is split at sentence ends into several blocks of the same speaker.
- Remove speech tags such as "he said" when the dialogue block already conveys who speaks.
- A character may be called by any of the aliases in parentheses: always use that character's id, never `new:`.
- A speaker who is not in the cast: set `who` to `new:<Name>` using the name as written in the source, and list that name in `newCast`.

### Cast (id — name (aliases))

{{CAST}}
