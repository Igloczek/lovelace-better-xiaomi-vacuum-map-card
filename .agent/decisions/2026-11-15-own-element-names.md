# Own element names, upstream name only as a safe alias

Recorded: 2026-11-15.

Up to 1.3 the fork registered upstream's element names, so loading both bundles made the second throw in `customElements.define`, and the Marketplace/HACS listing needs the fork as its own entry. Since 1.4.0 the card is `better-xiaomi-vacuum-map-card`, and `xiaomi-vacuum-map-card` is registered as an alias only when there is evidence no other bundle will define it.

The resource URL alone was rejected as that evidence: the fork's own Marketplace folder predates the rename and is served from `/local/community/lovelace-xiaomi-vacuum-map-card/`. The decision instead uses what happened: failed loads, a 2 s `whenDefined` window for loaded candidates, and the card's own `import.meta.url`. Storage keys moved to fork names; the one-time copy of upstream keys happens only when the alias is registered.

Sources: [PR #60](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/60), [PR #64](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/64).
