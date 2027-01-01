# Releasing

When a release ships, its numbering, alphas, pruning and the issue comments that follow are set by
the shared playbook in [`.agent/oss/`](.agent/oss/README.md) (`topics/releases.md`,
`topics/alphas.md`, `topics/pruning.md`, `channels/ha.md`). This file holds only the steps specific
to this card.

## Packaging

`.github/workflows/release.yml` builds `xiaomi-vacuum-map-card.js` and attaches it when a GitHub
release is published; its `Delete shipped pre-releases` job then runs
`scripts/prune-prereleases.mjs` (see `GITHUB_TOKEN=$(gh auth token) node scripts/prune-prereleases.mjs --dry-run`).
Check that workflow when changing release packaging. `Validate HACS` fails while a release has no
`xiaomi-vacuum-map-card.js` asset, so check it again once the asset is uploaded.

## Alpha

1. `scripts/guard origin/master` on the pull request head (the Vitest suite on the recorded fixtures,
   and changed code covered by tests).
2. Check the tag is free (`git ls-remote --tags origin <tag>`), push it by name on the pull request
   head, then `gh release create <tag> -R Igloczek/lovelace-better-xiaomi-vacuum-map-card --prerelease --latest=false --verify-tag`.
3. Check the uploaded `xiaomi-vacuum-map-card.js` carries the change.

## Stable release

1. **Take stock:** `git log <last tag>..origin/master`, open pull requests, open alphas and running
   agent threads. Everything merged since the last tag ships.
2. **Security:** `npm audit`, and no secrets in the bundle or the repository.
3. **Tests on the final head:** `scripts/verify --ci --with-e2e` (the visual suite in the CI image,
   WebKit included, and the real-Home-Assistant e2e suite) and `scripts/guard <last tag>`.
4. **Demo video:** re-record the README demo video when the release changes something the video
   itself shows: its layout, controls, colours, icons, wording, overlays or animations. A change the
   video never shows (an option it does not use, a dialog it does not open) does not need it. When a
   change might show in the video, re-record. Rebuild from the commit being released, re-record
   `docs/media/demo.mp4` and regenerate `docs/media/demo.webp`
   ([`scripts/demo-video/README.md`](scripts/demo-video/README.md)), check the frames, and commit
   both to `master`. `npm run check:demo-video` fails while `src/` has changed since the last release
   tag and the video has not; when no change shows in the video, pass `-- --no-ui-change` and say why
   in the release hand-off.
5. **Version:** the next minor (`vX.Y+1.0`), as the playbook's `ha` channel says. Check the tag is
   free first: on an existing tag `gh release create` publishes that old commit and no release
   workflow run follows. A stale tag in the way is deleted, never skipped around.
6. **`CHANGELOG.md` entry and release notes**, in plain English under `### Added` / `### Fixed`.
7. **Confirm** the uploaded `xiaomi-vacuum-map-card.js` and that `Validate HACS` passes on the tag.
   A changelog-only commit starts no Build run on `master`: the Build of the last code commit counts.
8. **Upstream tracking issue:** when the release fixes an upstream issue or pull request, add its
   row (full upstream URL, the problem, the stable release, the author's name without `@`) to the
   table in [#170](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/issues/170)
   and post one short comment there. Only stable releases count. The comment goes through the
   gate, never around it: the `oss-issue` workflow run for #170 posts it from its code step with
   `bun .agent/oss/bin/oss_issue.ts post 170 --as workflow:<run id> --body-file <file>`. A person
   who never wrote in #170 is @-mentioned once, ever, and only when the comment links their own
   report and says what the release does about it; the gate checks that link's author and refuses
   anyone the maintainer's account mentioned before anywhere on GitHub (the machine-wide claim log,
   then a GitHub search). Everyone else is named without `@`: anyone mentioned before, including
   the people @-mentioned in the 2026-12-15 #170 comment, and anyone beyond the gate's cap of two
   mentions per comment. Mentioning anyone a second time, in #170 or anywhere else, is spam; so is
   any other unusual action toward upstream reporters. If the gate refuses the comment for any
   other reason, stop and ask the maintainer; never split it, drop people or post around the gate.
   #170 is the only channel to upstream reporters: never write anything upstream.
