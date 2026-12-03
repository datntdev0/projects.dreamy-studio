---
paths: ["angular/**/*.{html,scss,ts}"]
---

# Angular

- RULE-A-001: DO NOT use an isolated stylesheet for an Angular component; 
  - use the global SCSS under `angular/styles`.
- RULE-A-002: MUST have a `data-testid` on the HTML element, named after the component.
- RULE-A-003: Keep imports sorted with the project's import-sorting rule.
- RULE-A-004: Keep each import declaration on ONE LINE within the configured line width:
  - Do not wrap named imports across multiple lines.
  - Split an over-long import into multiple single-line declarations from the same module path.
  - Do not use `// prettier-ignore` for imports.
- RULE-A-005: Split scss file with over 500 lines into multiple smaller files within a dedicated folder.