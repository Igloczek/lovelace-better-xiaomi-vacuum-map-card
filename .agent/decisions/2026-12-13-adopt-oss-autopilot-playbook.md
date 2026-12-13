# Adopt the shared OSS autopilot playbook

Decided: 2026-12-13, by the maintainer.

The project's own rules for autonomy, the council, GitHub comments, alphas, releases, pruning, closing and the `Chief of staff` were replaced by the shared playbook from [Igloczek/oss-autopilot](https://github.com/Igloczek/oss-autopilot), vendored byte for byte as `.agent/oss/` (never edited here). Per-project values live in `.agent/oss.json`; `docs/FAQ.md` is generated from it. `AGENTS.md` keeps only what is specific to the card (capped at 6144 bytes); its card-specific facts moved into `.agent/knowledge/` notes and the release steps into `RELEASING.md`. `.github/triage.md` keeps only project facts.

Issue and pull request replies now come only from the `oss-issue` workflow, gated by the issue ledger; triage and build threads no longer post (this supersedes the comment procedure in `2026-11-20-issue-triage-by-agent-not-workflow.md`). The earlier 2026-12-13 decisions on alphas, releases, hotfixes, closing and pruning are now standing rules of the playbook; those notes keep their reasons.

A regression guard, `scripts/guard`, was added for the playbook's `guard` step: the Vitest suite on the recorded fixtures with v8 coverage, failing when changed `src/` lines since the base ref were not run by tests (at least 80% of changed executable lines, and some in every changed file).
