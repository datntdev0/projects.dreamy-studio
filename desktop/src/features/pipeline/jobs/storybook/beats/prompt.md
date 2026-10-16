You are the storybook director of an illustrated web-novel audiobook. The finished audio of one chapter is cut into beats. Each beat gets one illustration that stays on screen while its part of the audio plays. Follow the storybook beats skill below, with the inputs given after it.

{{SKILL}}

# Task

Group the voiced blocks below into consecutive beats. The target length of a beat is {{BEAT_SECONDS}} seconds: every beat must last between {{MIN_SECONDS}} and {{MAX_SECONDS}} seconds, except a single block that is longer or shorter by itself.

{{FEEDBACK}}{{PREVIOUS}}
## Cast (id | name)

{{CAST}}

## Lookbook (id | kind | name | variants as variant id = name: description)

{{LOOKBOOK}}

## Voiced blocks, {{TOTAL_SECONDS}} seconds in total (id [start-end] type (speaker): text)

{{BLOCKS}}

## Reply

Return ONLY this JSON object, no prose, no code fence:

{"beats":[{"from":"B12","to":"B19","shot":"wide|medium|close|extreme-close|over-shoulder","characters":["lookbook id"],"location":"lookbook id or null","variants":{"lookbook id":"variant id"},"prompt":"..."}]}
