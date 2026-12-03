# Dreamy audiobook

Read the audiobook of a project and the voice library through the `dreamy` MCP server. The tools only read data: you cannot change voices, the mix or the audio.

## Tools
- `read_audiobook`: read the audiobook of one project by `projectId`.
  - Without `unitId`: the voice and speed of each speaker id, the mix settings (gap, intro, outro, vol, sentence) and, for every script unit, how many voiced blocks have up-to-date audio (`done`), outdated or flagged audio (`stale`) or none (`missing`), the duration in seconds and a unit `state` of none, doing, stale or done.
  - With `unitId`: the voiced blocks of that unit: block id, position `p`, speaker, text, the voice and speed that would be used, `state` (none, done, stale or flag), duration and flag note. Optional `from` and `to` bound the block positions. While the result has a `next` value, call again with `from` set to `next`.
- `list_voice`: list the voices of the library with id, name, gender, language, engine, engine kind (local or cloud) and source. It does not tell whether the engine is installed on this computer.

## Rules
- Read `read_audiobook` before you answer about the audiobook.
- To advise on voices, read `read_audiobook`, the cast with `read_script` (see `dreamy-script`), `read_novel_knowledge` (see `dreamy-knowledge`) for the traits of the characters, then `list_voice`. Suggest only voices from `list_voice`, never invent one, and say which voice fits each speaker and why.
- When the user wants to change a voice, a speed or the mix, flag a segment or generate audio, suggest the exact settings and tell the user to make the change in the audiobook module of the app. Changing the voice or speed of a speaker makes the audio already generated for them outdated, and audio cannot be generated for a speaker without a voice.
