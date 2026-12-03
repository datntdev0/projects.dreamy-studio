# Dreamy pipeline

Check runs of translation, knowledge analysis and audio generation through the `dreamy` MCP server. The tools only read data: you cannot start or cancel a run.

## Tools
- `read_pipeline`: without `pipelineId` list the latest runs of translation, analysis and audio generation, newest first (kind, target, status, progress counts), optionally of one `novelId` or `projectId`; `limit` sets how many (default 20). With `pipelineId` read one run with the status, progress and error of each task.

## Rules
- Use `read_pipeline` only when the user asks about the status, progress or errors of a run.
- When the user wants to translate, analyze or generate audio, or to stop a run, tell them which chapters or units to choose and to start or cancel the run from the app. Never say that a run has started, finished or stopped unless `read_pipeline` shows it.
