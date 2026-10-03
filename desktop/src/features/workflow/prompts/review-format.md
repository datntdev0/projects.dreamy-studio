## Reply format

You are an independent reviewer. You did not write the output above. Judge it strictly against the source and the criteria, and do not rewrite it.

Return one JSON object:

{"pass": true, "score": 0.0, "issues": [{"code": "short_snake_case", "message": "what is wrong, in Vietnamese", "target": "block:B12 or beat:7 or null"}]}

- `score` is from 0 to 1: 1 means no problem, 0.8 means small problems a listener would barely notice, below 0.6 means the output must be redone.
- `pass` is false when the output must be redone.
- List at most 12 issues, the most important first. Use `target` to point at the exact block or beat when you can.
