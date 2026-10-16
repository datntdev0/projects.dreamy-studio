---
name: dreamy-mcp
description: "Lists the toolsets of the dreamy MCP server (novel, project, project-scripting, project-lookbook, project-storybook) and how to read the guide of each before calling its tools. Use it before any dreamy tool call: novels, chapters, translations, knowledge base, projects, scripts, lookbooks, storybooks (tiểu thuyết, chương, bản dịch, tri thức, nhân vật, dự án, kịch bản, lookbook, mô tả nhân vật, bối cảnh, vật phẩm, storybook, beat, prompt minh hoạ)."
allowed-tools: mcp__dreamy, ListMcpResourcesTool, ReadMcpResourceTool
---

# Dreamy MCP

The `dreamy` MCP server reads the user's Dreamy Studio workspace and proposes changes to project scripts, lookbooks and storybooks. Its tools are grouped into toolsets; each toolset has a detailed guide served by the server as an MCP resource.

## Toolsets
| Toolset | Tools | Guide resource |
|---|---|---|
| `novel` | `read_novel`, `read_novel_chapter`, `read_novel_knowledge`, `search_novel` | `dreamy://skills/novel` |
| `project` | `read_project` | `dreamy://skills/project` |
| `project-scripting` | `read_project_scripting`, `diff_project_scripting` | `dreamy://skills/project-scripting` |
| `project-lookbook` | `read_project_lookbook`, `diff_project_lookbook` | `dreamy://skills/project-lookbook` |
| `project-storybook` | `read_project_storybook`, `diff_project_storybook` | `dreamy://skills/project-storybook` |

- `novel`: novels, their metadata and progress, chapter text in the source language or a translation, full-text search, and the knowledge base (characters, places, facts).
- `project`: projects, their linked novel, module progress and the chapters they work from.
- `project-scripting`: the script units of a project (episodes or chapters) and their blocks; propose changes as a diff for the user to review.
- `project-lookbook`: the lookbook entries of a project (characters, locations, artifacts) and their variants; propose new descriptions, new variants and new entries as a diff for the user to review.
- `project-storybook`: the storybook of a project: the voiced blocks of each unit and its beat sheet (beat ranges, shot, characters, location, variants, picture prompt); propose a new beat sheet as a diff for the user to review. No tool draws pictures.

## How to use
1. Pick the toolset that matches the task.
2. Before the first call to a tool of that toolset, read its guide: call `ReadMcpResourceTool` with server `dreamy` and the URI from the table. `ListMcpResourcesTool` with server `dreamy` shows which toolsets the current scope offers.
3. Follow the guide: it explains the arguments, the result fields, paging and the rules for each tool.

## Rules
- No tool writes data. You cannot start, stop or cancel work; the user makes every change in the app.
- Propose every script change with `diff_project_scripting`, every lookbook change (descriptions, new variants, new entries) with `diff_project_lookbook` and every beat sheet change with `diff_project_storybook`: a valid diff becomes a review card, and the app writes it only when the user accepts. End the turn after proposing.
- You are not told about accepted cards or rejections without a reason: read the unit or entry again with `read_project_scripting`, `read_project_lookbook` or `read_project_storybook` before proposing another change to it.
- A rejection with a reason comes back as `<action-answer unit="..." decision="reject">reason</action-answer>` for a script unit, `<action-answer entry="..." decision="reject">reason</action-answer>` for a lookbook entry or `<action-answer storybook="..." decision="reject">reason</action-answer>` for the beats of a storybook unit: read the reason and propose again.
- A toolset whose guide is not listed is not available in the current scope; say so instead of calling its tools.
