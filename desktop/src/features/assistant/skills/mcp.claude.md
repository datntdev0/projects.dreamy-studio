---
name: dreamy-mcp
description: "Lists the toolsets of the dreamy MCP server (novel, project) and how to read the guide of each before calling its tools. Use it before any dreamy tool call: novels, chapters, translations, knowledge base, projects (tiểu thuyết, chương, bản dịch, tri thức, nhân vật, dự án)."
allowed-tools: mcp__dreamy, ListMcpResourcesTool, ReadMcpResourceTool
---

# Dreamy MCP

The `dreamy` MCP server reads the user's Dreamy Studio workspace. Its tools are grouped into toolsets; each toolset has a detailed guide served by the server as an MCP resource.

## Toolsets
| Toolset | Tools | Guide resource |
|---|---|---|
| `novel` | `read_novel`, `read_novel_chapter`, `read_novel_knowledge` | `dreamy://skills/novel` |
| `project` | `read_project` | `dreamy://skills/project` |

- `novel`: novels, their metadata and progress, chapter text in the source language or a translation, and the knowledge base (characters, places, facts).
- `project`: projects, their linked novel, module progress and the chapters they work from.

## How to use
1. Pick the toolset that matches the task.
2. Before the first call to a tool of that toolset, read its guide: call `ReadMcpResourceTool` with server `dreamy` and the URI from the table. `ListMcpResourcesTool` with server `dreamy` shows which toolsets the current scope offers.
3. Follow the guide: it explains the arguments, the result fields, paging and the rules for each tool.

## Rules
- The tools only read data. You cannot change anything or start, stop or cancel work; the user makes every change in the app.
- A toolset whose guide is not listed is not available in the current scope; say so instead of calling its tools.
