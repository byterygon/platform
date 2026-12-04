# Mockups

Design mockups, kept in git so they outlive the chat sessions and accounts that drew them (TSK-185).
Each mockup is a folder of plain parts that rebuild the page exactly as it was published or
approved; `build.mjs` puts them back together.

```sh
node docs/mockups/build.mjs           # writes docs/mockups/dist/ (git-ignored)
node docs/mockups/build.mjs --check   # rebuilds in memory, compares with the recorded sha256
```

Open `docs/mockups/dist/<product>/<id>/index.html` in a browser, or
`docs/mockups/dist/mightyconsole/index.html` for every Mightyconsole mockup on one page. Nothing
here is built or tested by CI (`docs/mockups/**` is in `NO_TARGETS` of
`scripts/affected-rules.mjs`); run `--check` yourself after a change.

## Mightyconsole

| Folder | What | Task, spec | Status | Frame links |
| --- | --- | --- | --- | --- |
| `mightyconsole/shell-and-tools` | Navigation, layout, Temporal, LangGraph, NATS, decoding, Docker, routing, connection routes and SSH hosts, Choices (sections 1 to 11) | TSK-91, TSK-114; DOC-21, DOC-23 §10 | Approved 2026-11-25 (artifact v20) | `?solo=<id>&theme=&density=&app=` |
| `mightyconsole/security` | Sign-in, account menu, refusals, destroy, Users and roles, audit log, secrets, profiles | TSK-135; DOC-25 | Approved 2026-11-23 (v2) | anchors `#h1s` … `#hq` |
| `mightyconsole/tab-groups` | Tabs grouped by tool, preview tabs, the tree that follows the tab | TSK-111; DOC-21 §3.2.1 | Approved 2026-11-23; superseded by `browser-tabs` (TSK-194) except the tree that follows the tab | anchors `#h-strip` … `#h-choices` |
| `mightyconsole/browser-tabs` | Browser-style tabs: one flat strip, Open in new tab everywhere, Duplicate, the New tab page, a tab set per browser window | TSK-194; DOC-21 §3.2.1, Open question 68 | Approved 2026-11-30 (artifact v4) | anchors `#f-strip` … `#choices` |
| `mightyconsole/workspaces` | Workspaces: sidebar sections and folders, workspace settings, access by assignment, Users and roles (Groups, Workspaces), moving owners | TSK-168; DOC-27 | Approved 2026-12-01 (PR #288, d8cf40f) | `?solo=<id>&theme=&density=` |
| `mightyconsole/workspaces-model` | The workspace model explained (Vietnamese): roles, assignments, who does what, why it is safe | TSK-168; DOC-27 | Approved 2026-12-01 with the mockup | anchors `#s-formula` … `#s-q` |
| `mightyconsole/nats-monitor` | The NATS monitor: Monitor tab (KPI strip, tree grid, sparklines), Health rules, Events, Dead letters, Deliver again, states; English and Vietnamese | TSK-187; DOC-28 §3.2, 3.5 to 3.8 | Approved 2026-12-02 (PR #302) | `?solo=<id>&theme=&density=&lang=en\|vi` |
| `mightyconsole/kubernetes` | Kubernetes: the profile sheet with contexts, the tree, live resource lists, the object tab (Overview, YAML, Events), dry run, diff and apply, scale, restart, delete, logs, the terminal, secrets, roles and states; English and Vietnamese | TSK-82; DOC-21 §8, Open questions 70 to 83 | In review (PR to come) | `?solo=<id>&theme=&density=&lang=en\|vi` |
| `mightyconsole/combined.json` | The all-in-one page: shell-and-tools with the other three as sections 12 to 14, each in its own iframe | TSK-185 | Artifact v21 with section 14 now the workspaces round (TSK-168, not republished) | |

Each folder's `mockup.json` holds the same facts, the artifact it was published as, and the order of
its parts.

## A mockup's folder

| File | Holds |
| --- | --- |
| `mockup.json` | id, title, tasks, specs, status, approval, artifact, frame-link scheme, `fonts`, `sha256`, `parts` |
| `head.html` | The document start and `<title>` |
| `fonts.css` | `@font-face` rules; `@@FONT:<name>@@` is filled with the base64 of `packages/design-tokens/fonts` when `fonts` is `inline` |
| `tokens.snapshot.css` | The design tokens the mockup was approved with (see below) |
| `page.css` | The review sheet and the frames' styles |
| `icons.svg.html` | The SVG sprite of Fluent icons and tool marks (one long line) |
| `body.html` | The sheet: intro, controls, sections, notes and decisions |
| `script/NN-*.js` | The script, one file per section of it; `*.json.js` are icon path data. They are pieces of one script, not modules |
| `tail.html` | The document end |

`fonts`: `inline` (base64 in the page), `files` (copied next to the page as `fonts/`), `none`
(installed fonts). No font is stored here; all come from `packages/design-tokens/fonts`.

## Rules

- **Approved mockups are records.** Change one only to fix it; the change shows up as a new
  `sha256`, which goes into its `mockup.json` in the same commit, with the reason in the PR.
- **Tokens.** An approved mockup keeps `tokens.snapshot.css`, the tokens it was approved with
  (shell-and-tools differs from today's `generated/default` in four table values). A new mockup
  links `packages/design-tokens/generated/default/tokens.css` instead of copying it. A part may be a
  path outside the folder, as `browser-tabs` does: `../../../../packages/design-tokens/generated/default/tokens.css`;
  its `sha256` then changes with the tokens until it is approved and the snapshot taken.
- **Example data only.** Hosts, people, keys and fingerprints are made up (`*.example`, `*.corp`,
  `•••`); nothing that a secret scanner would mistake for a real secret.
- **Publishing.** An artifact is a view of a build: publish `dist/<product>/<id>/index.html` (with
  its `fonts/` when there are any). A Notion task cites the folder here first, the artifact second.
- **A new mockup** gets its own folder with `mockup.json`; it may be a single part. Run the build
  once, then record the `sha256` it reports.
