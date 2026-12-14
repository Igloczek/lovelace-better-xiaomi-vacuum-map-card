# Temporary files on the shared VM

Recorded: 2026-12-11. Updated: 2026-12-14.

On the shared Linux VM agents use, `/tmp` is a small RAM disk for tiny files only. Builds, browser downloads, archives and `node_modules` go to `$TMPDIR` or a scratchpad directory. `scripts/verify` sets its own `TMPDIR` on `/dev/shm` on Linux (outside the Playwright container) and removes it on exit.

Sources: `scripts/verify`.
