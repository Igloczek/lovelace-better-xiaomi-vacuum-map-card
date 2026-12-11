# Temporary files on the shared VM

Recorded: 2026-12-11.

On the shared Linux VM agents use, `/tmp` is a small RAM disk for tiny files only. Builds, browser downloads, archives and `node_modules` go to `$TMPDIR` or a scratchpad directory. `scripts/verify` sets its own `TMPDIR` on `/dev/shm` and removes it on exit. Leave no e2e container running (`npm run e2e:down`, `npm run e2e:prune`).

Sources: AGENTS.md "Local checks".
