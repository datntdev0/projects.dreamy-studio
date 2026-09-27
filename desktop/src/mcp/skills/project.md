# Dreamy project tools

Read the projects of the workspace through the `dreamy` MCP server. The tools only read data: you cannot change a project.

## Tools

### `read_project`
- Without `projectId`: list the projects (`projectId`, name, template, description, the linked `novelId`, `archived`, the enabled `modules`, `updatedAt`).
- With `projectId`: read one project.
  - Metadata, as in the list.
  - `srcKind` (`original` or `translation`) and `srcLang`: the text version of the linked novel the project works from.
  - `novel`: the linked novel (`novelId`, title, name, `lang`), `{ "missing": true }` when it was removed, or null when none is linked.
  - `moduleStates`: the progress of every enabled module (`id`, `state`, `done`, `total`, `note`).
  - `chapters`: the chapters of the linked novel the project works from (`chapterId`, `chapter` number, `title`).

## Rules
- Read the project before you answer about it.
- To read the text the project works from, use the novel tools (see the `novel` toolset): call `read_novel_chapter` with the linked `novelId` and `lang` set to `src` when `srcKind` is `original`, or to `srcLang` when it is `translation`.
- In a project scope the novel tools accept only the linked novel.
- When the user wants to change a project, suggest the exact change and tell the user to make it in the project view of the app.
