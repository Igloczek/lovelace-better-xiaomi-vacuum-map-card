# Issue triage: project facts

The shared playbook ([`.agent/oss/topics/triage.md`](../.agent/oss/topics/triage.md), with
`comms.md`, `issue-ledger.md` and `programs/issue.md`) decides how issues are handled and answered.
This file adds only what is specific to Better Xiaomi Vacuum Map Card.

## Docs

- User docs: `README.md`, `docs/configuration.md`, `docs/platforms.md`, `docs/templates/`,
  `docs/report-a-problem.md`, and the generated [`docs/FAQ.md`](../docs/FAQ.md).
- Released changes: `CHANGELOG.md`; fork-only behaviour: `FORK.md`; plans: `ROADMAP.md`.
- Releases: `gh release list -R Igloczek/lovelace-better-xiaomi-vacuum-map-card` (a version a user
  names may not exist).

## Scope

- In scope: the card itself on every supported platform template and selection type, its editor,
  and the documentation. A report from one vacuum is a sample of a general bug: check the other
  platform templates and selection types for it.
- Out of scope: changes to a user's Home Assistant setup as the fix, the vacuum integrations
  themselves (point to their trackers), and the map image the camera produces (Xiaomi Cloud Map
  Extractor, Valetudo and others have their own trackers).
- **Upstream is read-only:** never comment, open issues or pull requests, react, label or trigger
  anything on `PiotrMachowski/lovelace-xiaomi-vacuum-map-card`; its owner removes comments that point
  to the fork. Upstream reporters hear about fork fixes only through the tracking issue
  [#170](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/issues/170), which is
  the maintainer's own and gets no triage; agents post there only in the release step, through the
  `oss-issue` gate ([`RELEASING.md`](../RELEASING.md)).

## What to ask reporters for

- **Bugs:** the card configuration, the map camera's `calibration_points`, the vacuum integration
  and its version, and the browser console error ([FAQ](../docs/FAQ.md#what-to-attach-to-a-bug-report)).
  When reproducing needs their setup data, point them to `docs/report-a-problem.md`: their AI agent
  collects and redacts it.
- **Agent reports** carry `<!-- agent-report:v1 -->` in the body or a comment. Check one with
  `node scripts/agent-report/cli.mjs check <file>`; label a complete one `agent-report`, and for an
  incomplete one ask for the missing fields by name.
- **New platform requests:** platform templates come from upstream (`docs/platforms.md`). Check it
  first: the platform may already be supported. Otherwise say what the card can do with the generic
  setup and what the request still needs.
- **Data requests:** issues the maintainer opened to collect data from users (#48, #50–#53) wait for
  outside comments. Record data that arrives in the ledger and tell `Chief of staff` so it can pick
  up the unblocked work. A new data-request issue or doc leads with one short prompt for the user's AI
  agent that links the issue and does not restate it or explain access tokens (example: #50); the
  manual steps follow as "Or collect it by hand".

## Labels

The playbook's labels (`triaged`, `awaiting-confirmation`, `wontfix`, `duplicate`, `invalid`), plus
`agent-report` for a complete agent report and `triage-test` for the triage end-to-end fixtures
(filed by `.github/workflows/triage-e2e-file.yml`; cases in `.github/triage-e2e/`).
Every case costs an agent run: after a prompt or wiring change run one case, not the whole set.

## Reproducing

Use the unit and DOM tests (`npm test`, fixtures in `test/fixtures/`), the visual harness
(`test/visual/`, Chromium and WebKit) and the real-Home-Assistant e2e instance
(`test/e2e/README.md`): give the instance its own port and container, and stop it when done. Never
touch the maintainer's own Home Assistant to reproduce or work around anything.
