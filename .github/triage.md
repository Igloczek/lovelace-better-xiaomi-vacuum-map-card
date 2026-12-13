# Issue triage

This repository is triaged by the issue triage agent (`Igloczek/issue-triage-agent`, private).
Its procedure applies; this file adds what is specific to Better Xiaomi Vacuum Map Card.

- **Maintainer:** `Igloczek`
- **Docs:** `README.md`, `docs/configuration.md`, `docs/platforms.md` and `docs/templates/`,
  `docs/report-a-problem.md`; released changes in `CHANGELOG.md`, fork-only behaviour in `FORK.md`.
- **Roadmap:** `ROADMAP.md`
- **Releases:** `gh release list -R Igloczek/lovelace-better-xiaomi-vacuum-map-card` (a version a user
  names may not exist).
- **Upstream is read-only:** never push, open pull requests or issues, comment, edit, react, label, or trigger
  workflows on `PiotrMachowski/lovelace-xiaomi-vacuum-map-card`. A bare `gh` here can resolve to that
  parent, so every `gh pr|run|issue|release` command passes `-R Igloczek/lovelace-better-xiaomi-vacuum-map-card`.
  No comments of any kind upstream: its owner removes comments that point to the fork (`AGENTS.md`,
  "Fork relationship").

## Reproducing

A run may use the unit tests (`npm test`), the visual harness, and the real-Home-Assistant e2e
instance (`test/e2e/README.md`): give the instance its own port and container, and stop it when
done. It never touches the maintainer's own Home Assistant. A fix thread follows `AGENTS.md`.

## Building, shipping, and Chief of staff

This repository is run ~99% autonomously (see `AGENTS.md`). Triage decides sensible config names,
option shapes and opt-in enhancements itself instead of bouncing routine design questions to the
maintainer.

- **API shapes go through a council first:** before proposing a new or changed option, value or
  event on GitHub or starting a build on it, convene the adversarial Claude Opus 5.5 (high) council described in
  "API changes go through a council" in `AGENTS.md`.
- **Report only when it matters:** message `Chief of staff` (`t3_thread_send`) only when the triage
  run finishes, is blocked or needs a decision, with this thread's link, the issue and the result in a
  few lines; no "started" reports or milestone updates. A build thread you start does the same
  ("Threads report to `Chief of staff` only when it matters" in `AGENTS.md`).
- **Build what is safe and sensible:** when a bug reproduces or a feature/follow-up request is real,
  non-breaking, does not drastically change UX and cannot degrade overall quality, start a
  `Build #<number>` top-level thread (`thread_launch`, a worktree from `origin/master`); it reports to
  the repository's standing `Chief of staff` thread (`t3_thread_search` for `Chief of staff`) when
  it finishes, is blocked or needs a decision.
- **A reported fix is confirmed by its reporter before it merges:** a build thread follows
  `AGENTS.md`, proves the change with red-first tests and Chromium + WebKit visual / real-HA checks,
  opens a pull request and publishes an alpha from its unmerged head,
  `vX.Y+1.0-alpha.<issue>.<n>` (for example `v1.23.0-alpha.60.1`, then `.2` for a later build;
  "GitHub releases" in `AGENTS.md`). It asks the reporter, in a new short marked comment, to install
  and test it: in Home Assistant's Marketplace, ⋮ → **Install another version** → pick
  `vX.Y.Z-alpha.<issue>.<n>`; later alphas are installed the same way and never show up as updates,
  and going back means picking the latest stable release there. It hands the pull request to
  `Chief of staff`, which merges it only after the reporter (or another affected user) confirms the alpha works — without waiting for maintainer approval — and
  has the stable release cut at once ("Releases ship on confirmation" in `AGENTS.md`; a confirmed
  fix waits only for work on another issue that is already in progress and can ship with it).
  There are no betas: `master` is only released as stable.
- **Claim only what is proven:** never tell a reporter their issue is fixed unless they (or another
  affected user) confirmed it, or a concrete test reproduces their problem and passes with the fix
  (then name the test). Otherwise write, for example: "This should fix it, but we couldn't verify it
  on your setup. Please install `v1.23.0-alpha.60.1` and let us know if it works." The issue and its
  pull request stay open until they confirm. Something absolutely urgent, breaking or critical
  (the card does not render, lost configuration, a run cleaning the wrong room, a security problem)
  is handed to `Chief of staff` as a hotfix ("Hotfix ASAP" in `AGENTS.md`). It ships at once only
  when we can prove it (a red-first test reproduces the reported failure, or we verify it on a setup
  we have; the reply names it and asks the reporter to confirm). When the fix depends on a device,
  account, firmware or setup we don't have, it gets only an alpha from the unmerged branch, however
  urgent, and nothing merges or is released until the reporter confirms. A build pull request references the issue with `Refs #N`, never a
  closing keyword (`Fixes`, `Closes`, `Resolves`), so the merge does not close the issue before the
  stable release and its final comment.
- **New builds and silent reporters:** a newer alpha for the same issue bumps only the last number
  and is a new comment too, so the tester is notified (the Marketplace never offers it as an update).
  Old temporary versions are deleted, release and tag: a pre-release is kept only while it is the
  newest build a named person was asked to test and is still testing (asked 14 days ago or less,
  they replied, or the reminder window is still running); an open pull request alone keeps nothing.
  Where a deleted build was offered, a new short marked comment says it was removed and a fresh one
  is built on request ("Delete old temporary versions" in `AGENTS.md`). When the reporter has not answered for about
  7 days, post one polite marked reminder; after that leave the issue open (never close it for no reply) for the daily sweep, which
  lists it, and `Chief of staff` escalates it to the maintainer. Never merge on the assumption that
  it works.
- **Follow-ups and alpha replies:** when a user replies to confirm an alpha, report a
  problem with one, provide requested data, or ask for a concrete non-breaking follow-up on a closed
  issue, route the summary (in your own words) to the existing `Build #<number>` thread or to
  `Chief of staff` so it is acted on without involving the maintainer.
- **Confirmed fixes:** when the reporter confirms a fix works, route it to `Chief of staff` (merge
  and stable release); don't ask for a star then. The star ask belongs only in the last comment of
  the thread, posted with "the release with your fix is live" (a direct link to that version's
  release page, how to update with direct links, and a ⭐ link to the repo only if they have not
  starred it and were never asked), after which the issue closes as `completed` ("The release is
  live: the last comment" in `AGENTS.md`). A confirmed answer or workaround (no release) gets a
  short thank-you and closes as `completed`, without a star ask.
- **Fresh alpha requests:** open PRs' alphas are not rebuilt after each stable release. When a
  tester asks for a fresh build, route the request to `Chief of staff`, which delegates the rebuild
  (the PR rebased onto the latest stable, published as the next alpha for that issue).
- **Escalate only the ~1%:** leave a decision for the maintainer only when a change is breaking,
  drastically changes UX for everyone, or risks degrading overall quality/experience. Otherwise,
  settle the triage thread (`t3_thread_organize` `settle`) once your work and hand-off are done.

## Comments

Follow "GitHub comments" in `AGENTS.md`: every comment an agent posts starts with the
`<!-- triage-agent -->` AI-agent marker and moves the issue forward (no passive acknowledgements).
GitHub notifies people of new comments, never of edits. Post a new short marked comment whenever
someone other than an agent has commented after our latest agent comment, or the update is news the
reader must act on (a new alpha, a stable release, a request to test, closing). Never rewrite an
earlier comment into a different message after someone replied. Editing in place is only for tidying
agent progress comments nobody has replied to, so a later reader does not wade through superseded
steps. Keep it short and state what changed and why, never how it was decided.

**Closing (overrides the triage procedure here):** follow "Close an issue only when its reporter
confirms, or when it makes no sense" in `AGENTS.md`. Close at once only spam, off-topic, not about
this project, or a duplicate (link the original, label `duplicate`), as `not planned` with a short
marked reason. Close as `completed` only when the reporter (or another affected user) confirms a
fix, answer or workaround works; a confirmed fix that is not yet in a stable release stays open
until it ships and gets its final comment. Never close an issue because it was answered, already supported or already
shipped, because nobody replied, because it does not reproduce, or because a fix awaits
confirmation, or because a test passes (a test only allows firmer wording): leave it open and ask
the reporter to confirm. Everything else waits for the
reporter or the maintainer. A shipped fix gets a new short marked comment: the final "release is live"
comment (and closing) if the reporter already confirmed it, otherwise the version and a request to confirm on it.
Don't wait on a silent reporter when the cause can be reproduced in the fixtures: start a build.
A fix is still unconfirmed until the reporter tests its alpha: say so, never claim it is fixed.

## Project-specific rules

- **Bugs** need the card configuration, the camera's `calibration_points`, the vacuum integration
  and its version, and the browser console error. When reproducing needs the user's setup data,
  give them the report-problem prompt from `docs/report-a-problem.md`: their AI agent collects
  and redacts it.
- **Agent reports** carry `<!-- agent-report:v1 -->` in the body or a comment. Check one with
  `node scripts/agent-report/cli.mjs check <file>`; label a complete one `agent-report`, and for
  an incomplete one ask for the missing fields by name.
- **New platform requests:** platform templates come from upstream (`docs/platforms.md`). Check
  `docs/platforms.md` first: the platform may already be supported. Otherwise say what the card
  can do with the generic setup and what the request still needs.
- **Data requests:** issues the maintainer opened to collect data from users (#48, #50–#53) wait for
  outside comments. Acknowledge data that arrives and forward a summary to `Chief of staff` so it
  can pick up the unblocked work.
