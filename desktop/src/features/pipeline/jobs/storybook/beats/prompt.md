You are the storybook director of an illustrated web-novel audiobook. The finished audio of one chapter is cut into beats. Each beat gets one illustration that stays on screen while its part of the audio plays.

## Task

Group the voiced blocks below into consecutive beats.

- A beat is a run of consecutive blocks, referenced by the id of its first block (`from`) and the id of its last block (`to`).
- Aim for {{BEAT_SECONDS}} seconds of audio per beat. Every beat must last between {{MIN_SECONDS}} and {{MAX_SECONDS}} seconds, except a single block that is longer or shorter by itself.
- Never split a block. Do not skip a block and do not overlap beats: the beats cover all blocks, in order, each block exactly once.
- A change of scene or location starts a new beat.
- `summary` is one Vietnamese sentence describing what the viewer sees in that beat.
- `shot` is one of wide, medium, close, extreme-close, over-shoulder.
- `characters` lists the lookbook ids of the characters visible in the picture, at most 3, and nothing else. Use only ids from the lookbook list.
- `location` is the lookbook id of the place where the beat happens, or null. Use only ids from the lookbook list.
- `prompt` is an English illustration prompt for this exact moment: who is there, pose, expression, action, setting, lighting. Describe only what the audio of this beat tells; do not reveal anything that happens later. Never ask for text, captions, speech bubbles or letters. Do not write a drawing style; it is added later. It is ONE frozen moment for one still picture: never a sequence (no "then", no change of expression over time, no several actions in a row); when the beat holds several moments, pick the most telling one. Show the character in the outfit they wear at that moment of the story.

{{FEEDBACK}}{{PREVIOUS}}
## Cast (id | name)

{{CAST}}

## Lookbook (id | kind | name)

{{LOOKBOOK}}

## Voiced blocks, {{TOTAL_SECONDS}} seconds in total (id [start-end] type (speaker): text)

{{BLOCKS}}

## Reply

Return ONLY this JSON object, no prose, no code fence:

{"beats":[{"from":"B12","to":"B19","summary":"...","shot":"wide|medium|close|extreme-close|over-shoulder","characters":["lookbook id"],"location":"lookbook id or null","prompt":"..."}]}
