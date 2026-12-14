# User-reported fixes ship as an alpha and merge only after the reporter confirms

Decided: 2026-12-13, by the maintainer. Updated: 2026-12-14 (the standing rule is now the playbook's `topics/reported-fixes.md` and `topics/alphas.md`; this note keeps the reason).

Decision: work tied to a specific user's report is published as an alpha pre-release built from its unmerged pull request head, `vX.Y.0-alpha.<issue>.<n>` (for example `v1.23.0-alpha.60.1`, then `.2`), and merges only after the reporter confirms it works. Comments never claim a fix without that confirmation or a named test that reproduces the problem. Work not tied to a user report keeps the direct merge flow.

Why: issues kept being answered "fixed now" (merged locally proven fixes, shipped in a `master` beta), and the reporter came back several times saying it still did not work. Local fixtures and fakes are a sample of real vacuums and integrations, not proof for the reporter's setup.

Alternatives: keep merging locally proven fixes and confirm in the `master` beta (the old flow, which produced the false "fixed" claims); a beta from the PR head, replaced by alphas so that a beta meant "on `master` and known to work" (until betas were dropped). The `alpha.<issue>.<n>` form keeps tags semver-sortable, sorts before the same version's stable, and needed no tooling change: `npm version` in `release.yml` accepts it, `check-demo-video` only reads stable `vX.Y.Z` tags, and the installs chart skips pre-releases.

Later: betas from `master` were dropped the same day ([release on confirmation](2026-12-13-release-on-confirmation.md)), and with the playbook another affected user's word helps but no longer counts as the confirmation. Installing alphas: [Marketplace pre-release behaviour](../knowledge/marketplace-prerelease-behaviour.md); urgent fixes: [hotfix addendum](2026-12-13-hotfix-release-only-when-proven.md).
