# Intentional oddities kept by the lint audit

Recorded: 2026-11-27.

Type-aware oxlint (`eqeqeq` among others) deliberately keeps two loose `==` comparisons, each commented: they compare a Home Assistant state string with a number from YAML, and strict equality would break matching. `pointer-tracker`'s types are declared locally because its `exports` map has no `types` condition. The `replaceAll`, `Object.entries`/`fromEntries` and `Number.isNaN` polyfills were removed as no-ops; do not re-add them. Every card on a dashboard hears every `ll-custom` event, and `navigator.clipboard` is undefined outside a secure context (plain-http Home Assistant).

Sources: [PR #131](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/131), [PR #132](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/132).
