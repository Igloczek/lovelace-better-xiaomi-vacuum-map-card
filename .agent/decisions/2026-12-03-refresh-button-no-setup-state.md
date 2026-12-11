# Map refresh control: no set-up state, no registry writes

Recorded: 2026-12-03.

The first `map_source.refresh_button` (#139, shape agreed in a two-round council) showed admins a dimmed "set up" control when the extractor's Force map update button was disabled, found through `search/related` and registry calls. #144 removed all of that once Better Xiaomi Cloud Map Extractor 1.0.11 enabled the button by default, existing installs included. The button is now found only in `hass.entities` by registry `platform` plus `translation_key: force_update`; a disabled entity is missing there, which means "nothing to press". Guessing the button's entity id from the camera's id was rejected because it breaks on renamed entities. Do not re-add a set-up flow or registry writes.

Sources: [PR #139](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/139), [PR #144](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/144).
