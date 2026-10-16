# Storybook beats

How to cut the finished audio of one chapter into beats and describe the illustration of each beat. A beat is a run of consecutive voiced blocks; its illustration stays on screen while those blocks are heard. This skill only describes how to build the beats: the task gives the voiced blocks, the target length of a beat and how to return the beats.

## Inputs

- The voiced blocks of the chapter, in order, each with its id, start and end time, type, speaker and text.
- The target length of a beat, in seconds.
- The cast: the speakers, each with an id and a name.
- The lookbook: the characters, locations and artifacts of the story, each with an id and its variants (the outfits, ages, injuries or forms of a character; the time of day, weather or state of a place). One variant of each entry is the base.
- The current beat sheet of the chapter, when there is one.

## Beats

- A beat is a run of consecutive blocks, referenced by the id of its first block (`from`) and the id of its last block (`to`).
- Aim for the target length. Every beat lasts between half and one and a half times the target, except a single block that is longer or shorter by itself.
- Never split a block. Do not skip a block and do not overlap beats: the beats cover all blocks, in order, each block exactly once.
- A change of scene or location starts a new beat.
- Prefer to cut where the picture changes: a new action, a new character in view, a new place or a new moment.

## Fields of a beat

- `shot` is one of wide, medium, close, extreme-close, over-shoulder. Use wide to set a new place, medium for action between characters, close and extreme-close for emotion or a telling detail, over-shoulder for a conversation.
- `characters` lists the lookbook ids of the characters visible in the picture, at most 3, and nothing else. Use only ids from the lookbook.
- `location` is the lookbook id of the place where the beat happens, or null. Use only ids from the lookbook.
- `variants` maps every id of `characters` and `location` to the id of the variant of that entry that matches this beat: the outfit, age, injury or form a character has at that moment of the story, the time of day, weather or state of a place. Use only variant ids listed for that entry. A character is never shown in its base variant: always pick one of its outfit variants, the one closest to the beat. A character with no outfit variant cannot appear in a beat until one is added to the lookbook. A location left out falls back to its base variant. Keep the same variants through the beats of one scene unless the story changes them.
- `prompt` is an English illustration prompt for this exact moment: who is there, pose, expression, action, setting, lighting.
  - Describe only what the audio of this beat tells; do not reveal anything that happens later.
  - Never ask for text, captions, speech bubbles or letters.
  - Do not write a drawing style; it is added later.
  - It is ONE frozen moment for one still picture: never a sequence (no "then", no change of expression over time, no several actions in a row). When the beat holds several moments, pick the most telling one.
  - Show each character in the outfit of the chosen variant.

## Before returning

Check every beat: the beats cover every block once and in order, each lasts within the range, every id is a lookbook id and every variant belongs to its entry, the location and variants agree with the neighbouring beats of the same scene, and each prompt is one frozen moment that spoils nothing.
