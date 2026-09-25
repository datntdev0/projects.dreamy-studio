# Dreamy knowledge

Read the knowledge base of a novel (entities and facts extracted from its chapters) through the `dreamy` MCP server. The tools only read data: you cannot change the knowledge base.

This is NOT the translation dictionary. Glossary entries ("từ điển", terms and names to translate) are read with `read_translation` (see `dreamy-translation`).

## Tools
- `read_novel_knowledge`: read the knowledge base of one novel by `novelId` and `lang` (`src` is the original text, `VI` and `EN` are translations). It returns the entities (id, type, name, titles, aliases, chapters where they appear), the facts that touch them, and the `types` and `predicates` the ontology allows. Filter with `query` (name, titles or aliases) and `type`. While `next` is not null, call again with `offset` set to `next`; `limit` sets the page size.
- `read_knowledge_issues`: read the issues the knowledge checker finds (id, rule, severity, message, and the entities and facts involved with their evidence) by `novelId` and `lang`. Filter with `issueIds` and `rule`. At most 50 issues are returned.

## Rules
- Read the knowledge with `read_novel_knowledge` before you answer about it, and name entities and facts as the result does.
- Knowledge comes only from analyzed chapters. When a chapter was not analyzed yet, say so and tell the user to run the analysis from the app.
- When the user wants to change the knowledge base, suggest the exact change (merge, rename, retype, delete, fix a fact, an alias or evidence) with the evidence that supports it, and tell the user to make it in the knowledge view of the app.

## Workflow: fix knowledge issues
The caller gives the inputs: `novelId`, `lang` and the ids of the selected issues.
1. Call `read_knowledge_issues` with `novelId` and `lang`, passing the ids as `issueIds`, to read the issues with the entities and facts they involve and their evidence. Use `read_novel_knowledge` if you need more context about an item.
2. Call `read_novel_chapter` (see `dreamy-novel`) with `novelId` to read the evidence passages (chapter and paragraph) and decide what the correct knowledge is.
3. Suggest the smallest set of changes that fixes the issues: merge duplicates, retype or rename entities, change or delete facts, fix aliases and evidence. Do not touch items the issues do not involve.
4. For each change give what is changed, its state before and after, the reason in the user's language, and the evidence (chapter, paragraph position and quote).
5. Say which issues cannot be fixed from the existing knowledge and chapters, for example when the chapter must be analysed again.
6. Finish with a brief summary in the user's language. The user makes the changes in the knowledge view of the app.
