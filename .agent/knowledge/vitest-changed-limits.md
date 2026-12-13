# What `scripts/verify --changed` saves, and what makes it re-run everything

Recorded: 2026-12-13 (moved from `AGENTS.md`).

Vitest is the critical path of `scripts/verify` (about 25–50 s of a full run on the shared VM; the other steps finish in under 10 s alongside it). `--changed` (`vitest run --changed origin/master`, `VERIFY_BASE` overrides the ref) saves time only for leaf modules: anything the card element imports, which is most of `src/`, re-runs nearly every test file. Files that tests read rather than import (fixtures, language and platform-template JSON, the report-problem skill) are listed in `forceRerunTriggers` in `vitest.config.mts` and re-run everything; add a new runtime-read path there (see `vitest-force-rerun-glob-prefix.md`). DOM tests mount on the harness clock (`useHarnessClock()`), so a settle advances fake timers instead of sleeping; a new mounting test file does the same. On Linux the script puts `TMPDIR` on `/dev/shm` and unsets `DISPLAY`.

`scripts/verify --ci` cannot check the parts of `Validate HACS` that read GitHub (description, topics, issues enabled, the license's SPDX id, the release asset).
