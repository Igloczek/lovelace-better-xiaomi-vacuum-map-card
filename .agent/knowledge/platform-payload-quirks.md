# Platform service payload quirks

Recorded: 2026-11-14.

From the service-call contract matrix (#32): core Ecovacs (Deebot, Home Assistant 2026.3+) joins `rooms` and `coordinates` character by character, so `"13,14"` became `"1,3,,,1,4"`; the template sends lists with `id_type: number` (and strings before 2026.3 via `legacy_service_call_schemas`). Hypfer Valetudo go-to needs numeric x/y. `send_command` room mode needs numeric ids. Not fixable in the card: al-one/xiaomi_miot needs per-model `siid`/`aiid`, Simple Wyze and Neato match rooms by name, Roomba needs a per-room `type` variable. A platform template's `variables` are never applied (the schema test forbids them); a new template key needs both the TypeScript type and `test/regressions/platform-template-schema.test.ts`.

Sources: [PR #32](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/32), [PR #200](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/200), [PR #203](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/203).
