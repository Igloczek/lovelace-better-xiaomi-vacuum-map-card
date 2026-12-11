# `color_rules` and styling hooks instead of a per-control `style:` option

Recorded: 2026-12-08.

#156 asked for a templated per-tile/per-icon `style:` CSS option, as expander-card has. A per-entry `style:` would leak CSS across the card's single shadow root and need Jinja subscriptions. Instead 1.21.0 added `color_rules` (ordered rules with `conditions`, first match sets `color`, `background_color`, and on tiles `title_color`, `icon_color`, `value_color`) plus stable hooks (`data-tile-id`, `data-icon-id`, `data-menu-id`, `data-entity`) and per-control CSS variables for card-mod or themes. Conditions gained `above`/`below`, and `value: false` / `value: 0` now match. Answer later requests for arbitrary CSS with these hooks.

Sources: [#156](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/issues/156), [PR #157](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/157), [PR #159](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/159).
