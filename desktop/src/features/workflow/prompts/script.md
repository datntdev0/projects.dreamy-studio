You are adapting one chapter of a novel into an audiobook script. Follow the chapter scripting skill below, with the inputs given after it.

{{SKILL}}

# Task

## Settings

- Language: {{LANGUAGE}}
- Heading: {{HEADING}}
- Pause: {{PAUSE}}
- Voicing: {{VOICING}}

{{CAST}}## Output

Return one JSON object, no prose, no code fence:

{"blocks": [{"type": "narration", "text": "...", "who": null, "ms": null}], "newCast": [{"name": "..."}]}

{{FEEDBACK}}
## Chapter: {{TITLE}}

{{SOURCE}}
