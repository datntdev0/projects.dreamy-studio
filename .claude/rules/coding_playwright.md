---
paths: ["playwright/**/*.{ts}"]
---

# Playwright 

- RULE-V-001: Review the test list for redundant tests.
- RULE-V-002: Review whether tests can be written per story: one test per story.
- RULE-V-003: Keep imports sorted with the project's import-sorting rule.
- RULE-V-004: Keep each import declaration on ONE LINE within the configured line width:
  - Do not wrap named imports across multiple lines.
  - Split an over-long import into multiple single-line declarations from the same module path.
  - Do not use `// prettier-ignore` for imports.
- RULE-V-005: Structure tests as follows:
  - `test.describe` is one app launch; its scenarios share the same app session and run serially.
  - `test()` is one test scenario, description shouldn't over 50 characters.
  - `test.step` is one step of a scenario.
