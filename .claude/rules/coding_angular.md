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
- RULE-A-005: Organize a feature under `angular/features/<feature>/` following `features/novel` as the reference:
  - Root: flat non-UI files named `<feature>[.<area>].<role>.ts`.
  - `_components/`: presentational components shared by multiple areas of the feature.
  - `_dialogs/`: dialogs of the feature, named `<name>.dialog.ts|html`.
  - `<area>/`: one folder per screen; `container.panel.ts|html` hosts the editor tab, `inspector.panel.ts|html` hosts the inspector, other children are `<name>.component.ts|html`.
- RULE-A-006: Use the root file role suffix by its responsibility:
  - `.models.ts`: feature-local types and interfaces; backend/wire models belong to `@services/models`.
  - `.rules.ts`: constants and pure functions only; no DI, no signals.
  - `.service.ts`: `@Injectable({ providedIn: 'root' })` UI state and facade over `@services/*-context.service`.
  - `.dialogs.service.ts`: dialog open/close signals and requests; `.confirm.service.ts`: confirmation flows.
  - `.<topic>.ts`: extracted logic too large for its owner (e.g. `draft`, `ontology`, `provider`).
- RULE-A-007: Keep names consistent from file to class, selector and test id:
  - `<area>/<name>.component.ts` → class `<Feature><Area><Name>` → selector `app-<feature>-<area>-<name>`.
  - `<name>.panel.ts` → class suffix `Panel` → selector suffix `-panel`.
  - `_dialogs/<name>.dialog.ts` → class `<Feature><Name>Dialog` → selector `app-<feature>-<name>-dialog`.
  - `data-testid` equals the selector without the `app-` prefix, declared in the component `host`.
- RULE-A-008: Respect the dependency direction `<area>/`, `_dialogs/`, `_components/` → feature root → `@services`, `@shared`, `@components`:
  - Feature root files MUST NOT import from `_components/`, `_dialogs/` or `<area>/`.
  - Areas MUST NOT import each other; move shared UI into `_components/`.
  - Use relative paths within the feature and the `@features/...` alias across features.
  - Code outside the feature (`layout/`, `pages/`) imports only panels, dialogs and services.
- RULE-A-009: Write components as standalone with `ChangeDetectionStrategy.OnPush` and a separate `templateUrl`:
  - Use `inject()`, `input()` and `output()` instead of constructor injection and decorators.
  - Bind derived state and effects to named methods: `computed(this.buildX.bind(this))`, `effect(this.syncX.bind(this))`.
