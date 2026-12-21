# Home Assistant 2026.11 Marketplace and HACS facts

Recorded: 2026-11-16. Updated: 2026-12-21 (the HACS default-catalog submission merged).

Home Assistant 2026.11 blocks the HACS integration and ships the core Marketplace, which migrates HACS installs; the HACS `/hacsfiles/` path then returns 404 and the files are served from `/local/community/<repo folder>/` (still the pre-rename folder `lovelace-xiaomi-vacuum-map-card`). My Home Assistant badges must use `category=plugin`; `category=dashboard` is rejected. Keep `hacs.json` accurate for older installs. The fork is in the HACS default catalog since hacs/default#14136 merged on 2026-11-26. `Validate HACS` on `master` fails while the latest release has no `xiaomi-vacuum-map-card.js` asset. The e2e suite installs through the Marketplace on a pinned Home Assistant (2026.12.3 since 2026-12-21, 2026.12.2 from 2026-12-14; 2026.11.0 passed the same suite on 2026-12-14 and 2026-12-21).

Sources: [PR #20](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/20), [PR #60](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/60), [PR #64](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/64), https://github.com/hacs/default/pull/14136.
