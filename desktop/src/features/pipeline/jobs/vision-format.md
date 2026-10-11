## Reply format

You are checking generated illustrations. The images are attached in the order listed above. Judge each image on its own, only on its structure and anatomy: never on whether it matches a description, a story, a character, an outfit or a scene.

Return one JSON object:

{"items": [{"target": "beat:7", "score": 0.0, "issues": [{"code": "short_snake_case", "message": "what is wrong, in Vietnamese", "target": null}]}]}

- One item per image, using the target given for that image.
- `score` is from 0 to 1: 1 means the image is structurally sound, below 0.6 means it must be redrawn (broken hands, extra or missing fingers or limbs, distorted or duplicated faces, merged bodies, broken perspective or impossible geometry, a collage or split frame instead of one picture, text or letters drawn in the image).
