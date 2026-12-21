# Map refresh control: no set-up state, no registry writes

Recorded: 2026-12-03. Updated: 2026-12-21.

The first `map_source.refresh_button` (#139, shape agreed in a two-round council) showed admins a dimmed "set up" control when the extractor's Force map update button was disabled, found through `search/related` and registry calls. #144 removed all of that once Better Xiaomi Cloud Map Extractor 1.0.11 enabled the button by default, existing installs included. The button is now found only in `hass.entities` by registry `platform` plus `translation_key: force_update`; a disabled entity is missing there, which means "nothing to press". Guessing the button's entity id from the camera's id was rejected because it breaks on renamed entities. Do not re-add a set-up flow or registry writes.

Why the control exists: a map edited while the vacuum is docked shows up late, because the extractor does not keep downloading the map of a docked vacuum. A cheap "map changed" signal from every vendor would have made a button unnecessary, but the extractor's research (2026-12-01) found one only for some Xiaomi MIoT models and, for a change of the selected map, Roborock. The control is in the card because users do not find an extractor entity on their own.

Sources: [extractor PR #64](https://github.com/Igloczek/better-xiaomi-cloud-map-extractor/pull/64), [PR #139](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/139), [PR #144](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/144).
