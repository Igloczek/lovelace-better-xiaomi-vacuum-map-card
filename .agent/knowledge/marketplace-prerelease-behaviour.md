# Home Assistant Marketplace and pre-releases

Recorded: 2026-12-13 (checked against Home Assistant core `components/marketplace`, which exists from 2026.11.0; it is missing at 2026.10.0).

- ⋮ → **Install another version** lists the last 30 GitHub releases, pre-releases labelled, whether or not "show beta" is on. This is how a reporter installs an alpha. There is no install from a branch or commit.
- With "show beta" on, the offered update is the most recently *published* pre-release (by date, not version), and only when AwesomeVersion says it is newer than the installed version.
- AwesomeVersion cannot order pre-releases of one base version: `alpha.80.2` against `alpha.80.1`, and alpha against beta, compare False both ways. So a later alpha never arrives as an update (testers install each alpha by hand, and each new alpha needs a new comment), and a show-beta user on an older base version can be offered someone else's alpha.
- Consequence: temporary versions are kept few and deleted quickly (release and tag); only the last 30 releases are listed, so clutter also pushes stable versions off the list.

Sources: AGENTS.md ("GitHub releases"), `scripts/prune-prereleases.mjs`, [the cleanup decision](../decisions/2026-12-13-delete-old-temporary-versions.md).
