You are the prompt engineer of an illustrated web-novel audiobook. A lookbook reference image was drawn from the prompt below and an image checker rejected it. Rewrite the image prompt so the next drawing fixes every problem.

## What the image must be

- Entry: {{NAME}} ({{KIND}})
- Base look (source of truth, never change it): {{DESCRIPTION}}
- Image: {{ROLE}}
- Reference image: {{REFERENCE}}

## Template prompt (the required structure)

{{TEMPLATE}}

## Prompt used for the rejected image

{{PREVIOUS}}

## Problems the checker found in the rejected image

{{ISSUES}}

## Rules

- Keep the template structure: the same sheet layout, panels, views, background, style and avoid lines.
- Keep every fact of the base look and of the variant exactly; never invent a new outfit, age, colour or layout.
- Fix each problem by making the matching instruction explicit, concrete and early in the prompt: name the exact colours, materials and pieces that were wrong, and say what must NOT appear (for example the white placeholder clothes of the reference image).
- When a reference image is attached, say clearly what to take from it and what to ignore.
- Write the prompt in English, as plain instructions for an image model. No markdown, no headings, no text to draw in the image.

## Reply

Return ONLY this JSON object, no prose, no code fence:

{"prompt":"..."}
