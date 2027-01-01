# Agent guide

Better Xiaomi Vacuum Map Card: a TypeScript/Lit Home Assistant card, Igloczek's fork of
`PiotrMachowski/lovelace-xiaomi-vacuum-map-card`.

**The shared playbook in [`.agent/oss/`](.agent/oss/README.md) wins on everything it covers**
(autonomy, council, issues, comms, alphas, releases, pruning, closing, security, memory). Never edit
it here; rule changes go upstream. This project's values are in [`.agent/oss.json`](.agent/oss.json);
`docs/FAQ.md` is generated from it. This file is only what is specific to the card.

## Memory

Facts and decisions are in `.agent/knowledge/` and `.agent/decisions/` (playbook `topics/memory.md`).
Search them before guessing (`memory_search`); add notes in the same pull request, then
`iglo.memory prepare` and commit `.agent/memory-vectors/`.

## Scope and public API

- Priorities: never break existing setups ([`FORK.md`](FORK.md) compatibility promise), then
  real-browser reliability (WebKit: Safari and the Home Assistant iOS/macOS apps), then low friction.
- The API (council required): configuration keys, shapes, values and defaults; template variables;
  events; element names (`custom:better-xiaomi-vacuum-map-card`, alias `custom:xiaomi-vacuum-map-card`);
  service call schemas; the agent-report format; the release asset name `xiaomi-vacuum-map-card.js`.
- Feedback for a card action shows on the control that started it, never only in a toast; busy and
  result states, accessible, no fixed waits (`.agent/knowledge/card-action-feedback.md`).

## Fork and upstream

- **Upstream is read-only**: never push, open issues or PRs, comment, react or trigger anything on
  it. Every `gh pr|run|issue|release` passes `-R Igloczek/lovelace-better-xiaomi-vacuum-map-card`.
- Fork-only behaviour is listed in `FORK.md`; add every intentional difference there: what changed
  and why, never how it was decided. Syncing:
  [`.agents/skills/sync-upstream/SKILL.md`](.agents/skills/sync-upstream/SKILL.md) and its
  fork-differences checklist; never delete a fork test, `FORK.md` row or doc anchor to make an import pass.
- Upstream reporters hear about fixes only through
  [#170](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/issues/170) ([`RELEASING.md`](RELEASING.md)).

## Project map

- `src/xiaomi-vacuum-map-card.ts`: the element (state, Lit lifecycle, `render()`, card API). Keep it to
  wiring; behaviour goes in `src/card/` (one module per area: presets, selection, zones, map-taps,
  rooms, room-labels, active-run, run, events, map-view, map-refresh, render, registry, styles).
  Lifecycle rules: `.agent/knowledge/card-class-is-wiring.md`.
- `src/model/`: map models, geometry, `RoomColorDetector` (stages in `src/model/room-detection/`).
  `src/types/` config types, `src/config-validators.ts` validation, `src/config-normalization.ts`
  runs first. Platform templates: `src/model/generators/platform_templates/`.
- User docs: `README.md`, `docs/configuration.md`, `docs/platforms.md`; contributing, templates and
  translations: `CONTRIBUTING.md`. Plans in `ROADMAP.md`, releases in `CHANGELOG.md` and `RELEASING.md`.

## Map geometry and WebKit

- Keep vacuum, calibrated map, image-pixel and CSS-pixel coordinates distinct; use
  `CoordinatesConverter` and `calculateRealScale()`, never `getBoundingClientRect()` for scale
  (`.agent/knowledge/map-coordinate-spaces.md`). Verify overlays at several zooms and rotations.
- Every map overlay is proven by its pixels in Chromium **and WebKit** (`test/visual/paint.spec.ts`).
  Put placement on the SVG element around a `foreignObject`, never on the HTML inside it
  (`.agent/knowledge/webkit-foreignobject-paint.md`).

## Tests and checks

- `scripts/verify` is the one entrypoint (`--help`); CI runs the same. Before every push touching
  `src/`, `test/`, the build or CI: `scripts/verify --ci` (visual suite in the pinned Playwright image,
  Chromium + WebKit; exit 3 `INCOMPLETE` is not green), plus `scripts/verify --with-e2e` when Home
  Assistant behaviour or the e2e harness changes. Iterate with `--changed`. Add the `visual` label
  only after the local visual run passed.
- Time budget: the visual suite takes at most about 10 minutes, in CI and locally. Keep the shards
  balanced by recorded duration, never with more workers per shard (`test/visual/README.md`).
- Regression guard before an alpha or release: `scripts/guard <base-ref>` (Vitest suite on the
  recorded fixtures with coverage; changed `src/` lines must be run by tests).
- Test levels: logic in Vitest DOM tests (`test/`, harness clock), rendering in `test/visual/`,
  Home Assistant behaviour in `test/e2e/` (real instance). New map tests use the realistic
  `test/fixtures/apartment/` floor plan; extend its generator when a user's map shows something new.
- e2e: give each worktree its own `E2E_CONTAINER`, `E2E_HA_PORT`, `COMPOSE_PROJECT_NAME`; leave no
  container running (`npm run e2e:down`, `npm run e2e:prune`; `test/e2e/README.md`).
- `npm run format` (oxfmt) before committing. Markdown-only edits (not `README.md`) may go straight
  to `master` with `npm run check:docs`.
