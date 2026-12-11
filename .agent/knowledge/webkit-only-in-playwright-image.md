# WebKit runs only in the Playwright Docker image on the shared VM

Recorded: 2026-12-11.

WebKit cannot start on the shared Linux VM: its system libraries are missing. Run WebKit (visual and e2e) from `mcr.microsoft.com/playwright` at the version pinned in `visual.yml`, or on a Mac. For e2e, run the image in the instance container's network (`--network container:<E2E_CONTAINER>`, `E2E_HA_URL=http://127.0.0.1:8123`); that address differs from the host's, which matters for sessions ([webkit-e2e-login-refresh-token](webkit-e2e-login-refresh-token.md)). `scripts/verify --ci` does this for the visual suite and ends `INCOMPLETE` (exit 3) when Docker or the image is missing, which is not a pass. On Apple Silicon the image is emulated, about five minutes a pass.

Sources: [test/e2e/README.md](../../test/e2e/README.md#engines-and-waiting), [PR #204](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/204).
