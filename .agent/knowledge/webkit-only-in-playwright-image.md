# WebKit runs only in the Playwright Docker image on the shared VM

Recorded: 2026-12-11.

WebKit cannot start on the shared Linux VM: its system libraries are missing. Run WebKit (visual and e2e) from `mcr.microsoft.com/playwright` at the version pinned in `visual.yml`, or on a Mac. For e2e, run the image in the instance container's network (`--network container:<E2E_CONTAINER>`, `E2E_HA_URL=http://127.0.0.1:8123`); that address differs from the host's, which matters for sessions ([webkit-e2e-login-refresh-token](webkit-e2e-login-refresh-token.md)). `scripts/verify --ci` does this for the visual suite and ends `INCOMPLETE` (exit 3) when Docker or the image is missing, which is not a pass. On Apple Silicon the image is emulated, about five minutes a pass.

`scripts/verify --with-e2e` (and `--ci --with-e2e`) does **not** do this for e2e: it runs both projects on the host, so every WebKit e2e test fails at `browserType.launch` ("Host system is missing dependencies") and the step reports FAIL even when Chromium is green. Recipe used for the v1.23.0 release (2026-12-13), after the verify run built `dist/`: `E2E_HA_PORT=<port> node test/e2e/fresh.cjs --keep --no-build -- --list` (prepares the instance, runs no test), then `docker run --rm --network container:xvmc-e2e-ha-<port> --user "$(id -u):$(id -g)" -e HOME=/tmp -e CI=1 -e E2E_HA_URL=http://127.0.0.1:8123 -e E2E_CONTAINER=xvmc-e2e-ha-<port> -v "$PWD:/work" -w /work --ipc=host mcr.microsoft.com/playwright:<pinned> npx playwright test -c test/e2e/playwright.config.ts --project=webkit` (about 12 minutes), then `E2E_HA_PORT=<port> npm run e2e:down`.

Sources: [test/e2e/README.md](../../test/e2e/README.md#engines-and-waiting), [PR #204](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/204).
