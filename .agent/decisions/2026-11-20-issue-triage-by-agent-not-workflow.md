# No workflow comments on issues; triage is an agent

Recorded: 2026-11-20.

The original agent-report workflow answered every outside issue with the same request for a report, feature requests included, and its pattern-based secret scrubber rewrote the maintainer's own how-to (it took a `?token=…` placeholder for a leak). Pattern matching cannot tell a placeholder from a leak or a feature request from a bug. Since 2026-11-20 no workflow comments on or edits issues; triage is an agent (Igloczek/issue-triage-agent, private) run from a webhook, and this repository keeps only `.github/triage.md` and its e2e cases. The user-side `report-problem` skill redacts in code, not by agent judgement, and never collects the map image.

Superseded (2026-12-13): issue and pull request replies now come only from the playbook's `oss-issue` workflow, gated by the issue ledger, and triage follows the playbook's `topics/triage.md` with `.github/triage.md` for project facts; see `2026-12-13-adopt-oss-autopilot-playbook.md`. The reasons above (no pattern-based scrubbing of issues, redaction in code on the user's side) still hold.

Sources: [PR #22](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/22).
