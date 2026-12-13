# User-reported fixes ship as an alpha and merge only after the reporter confirms

Recorded: 2026-12-13.

Decision (maintainer): work tied to a specific user-reported issue or pull request is published as an alpha pre-release built from its unmerged pull request head, `vX.Y+1.0-alpha.<issue>.<n>` (for example `v1.23.0-alpha.60.1`, then `.2`), and merges only after the reporter or another affected user confirms it works. Betas carry only work already on `master` and known to work; stable releases are unchanged. Comments never claim a fix without that confirmation or a named test that reproduces the problem. A silent reporter gets one reminder after about 7 days, then the daily sweep lists the issue and `Chief of staff` escalates it to the maintainer; nothing merges on assumption. Dependabot, internal refactors and work not tied to a user report keep the direct merge flow.

Why: issues kept being answered "fixed now" (merged locally proven fixes, shipped in a `master` beta), and the reporter came back several times saying it still did not work. Local fixtures and fakes are a sample of real vacuums and integrations, not proof for the reporter's setup.

Alternatives: keep merging locally proven fixes and confirm in the `master` beta (the old flow, which produced the false "fixed" claims); a beta from the PR head (the old bucket 2), replaced by alphas so a beta always means "on `master` and known to work". The `alpha.<issue>.<n>` form keeps tags semver-sortable, sorts before the same version's betas and stable, and needs no tooling change: `npm version` in `release.yml` accepts it, `check-demo-video` only reads stable `vX.Y.Z` tags, and the installs chart skips pre-releases.

Installing and cleaning up alphas: see [Marketplace pre-release behaviour](../knowledge/marketplace-prerelease-behaviour.md) and [the cleanup decision](2026-12-13-delete-old-temporary-versions.md).

Urgent hotfixes: see [the hotfix addendum](2026-12-13-hotfix-release-only-when-proven.md); they ship at once only when we can prove the fix ourselves, otherwise as an alpha awaiting the reporter.

Sources: AGENTS.md ("Who decides what ships", "GitHub releases", "Claim only what is proven"), `.github/triage.md`.

Update 2026-12-13: betas from `master` are gone and a confirmed fix ships as a stable release at once ([release on confirmation](2026-12-13-release-on-confirmation.md)).
