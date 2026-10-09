## Reply format

You are checking generated illustrations. The images are attached in the order listed above. Judge each image on its own.

Return one JSON object:

{"items": [{"target": "beat:7", "score": 0.0, "issues": [{"code": "short_snake_case", "message": "what is wrong, in Vietnamese", "target": null}]}]}

- One item per image, using the target given for that image.
- `score` is from 0 to 1: 1 means the image is right, below 0.6 means it must be redrawn (wrong character, wrong outfit, unreadable text or letters drawn in the image, broken hands or faces, wrong scene).
