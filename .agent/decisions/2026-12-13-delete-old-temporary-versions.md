# Old temporary versions are deleted, release and tag

Recorded: 2026-12-13.

Decision (maintainer): no clutter on GitHub Releases. Every old pre-release is deleted, both the GitHub release and its tag; stable releases are never deleted. Betas go once a stable release containing them ships. An issue's alphas all go once it is resolved (merged and shipped in a stable) or abandoned; a superseded alpha goes once the next one is out, unless the reporter is still testing it. Alphas of open pull requests waiting for their reporter stay.

How: `release.yml`'s `Delete shipped pre-releases` job (`scripts/prune-prereleases.mjs`, tested in `test/prune-prereleases.test.ts`) runs on every stable publish and deletes betas with base version at or below the stable, and alphas whose pull request merged into that stable while none of the issue's pull requests is open. Superseded and abandoned alphas are left to the daily sweep and the build threads.

Why alphas are matched by pull request, not ancestry: pull requests are squash-merged, so an alpha's tagged commit is never on `master` (the extractor's workflow, which deletes pre-releases whose commit the stable contains, only works for betas there). The script finds an alpha's pull requests through GitHub's commit-to-pull-request link for every alpha of the issue (an earlier build's commit may be force-pushed away) and through the issue number when it is itself a pull request, then checks the squash merge commit against the stable tag.

Why delete at all: the Marketplace lists only the last 30 releases and can offer a show-beta user someone else's alpha ([Marketplace pre-release behaviour](../knowledge/marketplace-prerelease-behaviour.md)).

Sources: AGENTS.md ("Delete old temporary versions", "Cutting a stable release" step 10), `.github/triage.md`.

Update 2026-12-13: betas are no longer published; the job still deletes leftover ones ([release on confirmation](2026-12-13-release-on-confirmation.md)).
