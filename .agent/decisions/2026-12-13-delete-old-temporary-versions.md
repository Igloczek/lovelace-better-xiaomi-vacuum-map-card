# Old temporary versions are deleted, release and tag

Decided: 2026-12-13, by the maintainer (made stricter the same day). Updated: 2026-12-14 (the standing rule is now the playbook's `topics/pruning.md`; this note keeps the reasons and the card's tooling).

Decision: no clutter on GitHub Releases. Every obsolete pre-release is deleted, the GitHub release and its tag; stable releases never are. A pre-release stays only while it is the newest build a specific person was asked to test and is still testing; an open pull request alone keeps nothing.

How on this card: `release.yml`'s `Delete shipped pre-releases` job (`scripts/prune-prereleases.mjs`, tested in `test/prune-prereleases.test.ts`) runs on every stable publish and deletes betas with base version at or below the stable, and alphas whose pull request merged into that stable while none of the issue's pull requests is open. It only handles that stable-release case; superseded and abandoned builds are left to the sweep and the build threads.

Why alphas are matched by pull request, not ancestry: pull requests are squash-merged, so an alpha's tagged commit is never on `master` (the extractor's workflow, which deletes pre-releases whose commit the stable contains, only works for betas there). The script finds an alpha's pull requests through GitHub's commit-to-pull-request link for every alpha of the issue (an earlier build's commit may be force-pushed away) and through the issue number when it is itself a pull request, then checks the squash merge commit against the stable tag.

Why delete at all: the Marketplace lists only the last 30 releases and can offer a show-beta user someone else's alpha ([Marketplace pre-release behaviour](../knowledge/marketplace-prerelease-behaviour.md)).
