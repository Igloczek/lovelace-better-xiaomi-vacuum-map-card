# Stable releases ship on confirmation, no betas, star ask in the last comment

Recorded: 2026-12-13. Replaces the weekly Friday release and the `master` betas set on 2026-12-10.

Decision (maintainer):

- **No weekly releases.** A stable release ships right after a fix is confirmed working: `Chief of staff` merges the pull request, then the stable release is cut at once. Confirmed means the reporter (or another affected user) confirmed it on the alpha, or, where an alpha does not apply (a hotfix we can prove, our own finding), our own red-first repro test passes.
- **Ship together only with work already under way.** A confirmed fix is held only when work on another issue is in progress and can ship in the same release; never for work that has not started.
- **No beta releases from `master`.** `master` is only released as stable. Leftover betas (`v1.23.0-beta.1`) are deleted once a stable release containing them is out; `scripts/prune-prereleases.mjs` still handles them.
- **The star ask is the last comment in the thread**, posted with "the release with your fix is live": a direct link to that version's release page, how to update with direct links (Settings → Updates or the Marketplace on Home Assistant 2026.11+, HACS before), and a polite link to the repository for a ⭐ only if they have not starred it and were never asked. It is no longer sent at confirmation time. After it the issue closes as `completed`.

Why: a confirmed fix waiting days for a Friday release, behind a beta nobody needs, kept reporters waiting for no gain; the alpha already proves the fix on their setup. Asking for a star when the fix is actually available to install is the natural end of the thread.

Unchanged: alphas from the unmerged branch, no unverified "fixed" claims, `Refs #N` instead of closing keywords, no clutter on Releases, closing only noise or on the reporter's confirmation, the demo-video check for each stable release, minor by default and patch only for a hotfix of the release that just shipped.

The weekly task's refactoring and dependency-update steps went with it; the release thread still runs `npm audit` and the secret check.

Sources: AGENTS.md ("Releases ship on confirmation", "Cutting a stable release", "The release is live: the last comment"), `.github/triage.md`.
