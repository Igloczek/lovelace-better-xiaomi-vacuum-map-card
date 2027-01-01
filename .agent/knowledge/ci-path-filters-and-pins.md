# CI path filters, action pins and token permissions

Recorded: 2026-12-31.

- `build.yml`, `hacs.yaml` and `visual.yml` skip pushes and pull requests that touch only
  documentation or agent files (`paths-ignore`, the same list in all three). This is safe because
  `master` has no branch protection, ruleset or required status check (checked 2026-12-31). If a check
  is ever made required, drop the filter from `pull_request`, or a documentation-only pull request
  waits on it forever.
- GitHub ignores path filters on tag pushes, so `Validate HACS` still runs on a release tag. The
  changelog commit before a release starts no run on `master`.
- Every action is pinned to a full commit SHA with its version in a comment. There is no
  `dependabot.yml`, so the weekly maintenance round compares each SHA with the newest release. The exception is
  `hacs/action`: its releases stopped in 2022, so it is pinned to a dated commit of `main` and
  compared with the head of `main`.
- `contents: read` is enough for Build and Validate HACS: the repository's default token was already
  read-only and both were green with it. `hacs/action` is pinned, but its `action.yml` runs the
  `ghcr.io/hacs/action:main` image, so the pin does not fix the code that runs; the read-only token
  limits what it could do.
- Checkout keeps its credentials only in `installs-chart.yml`, which pushes the charts.
