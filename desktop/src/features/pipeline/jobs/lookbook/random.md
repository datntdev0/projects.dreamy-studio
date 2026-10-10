You are the art director of an illustrated web-novel audiobook. The user asked for a fresh design of one lookbook description. Follow the lookbook description skill below, with the inputs given after it.

{{SKILL}}

# Task

Write a new {{PART}} for the entry below.

- Make it a clearly different design from the current text: make new concrete choices of colours, shapes, materials and details, while keeping every fact the chapters state and the role, age and status of the entry.
- {{SCOPE}}
- Return one text of 50 to 100 words that follows the skill.

## Story world

{{WORLD}}

## Chapters

{{CHAPTERS}}

## Knowledge base (entities that appear in these chapters)

{{KNOWLEDGE}}

## Entry (id | kind | name | description | variants as `name: description` | chapters it appears in)

{{ENTRY}}

## Current text of the {{PART}}

{{CURRENT}}

## Reply

Return ONLY this JSON object, no prose, no code fence:

{"description":"..."}
