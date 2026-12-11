# Support: each `map_modes` entry is a separate mode

Recorded: 2026-11-27.

A recurring mistake: users add `room_names` (or another per-mode option) as a new `- template: vacuum_clean_segment` entry instead of inside their existing ROOM mode. Each `- ` entry under `map_modes` is its own mode and the card opens on the first, so the new mode takes over with the template's name ("Rooms"). Fix: move the option into the user's existing mode and delete the extra entry. Related: `room_labels: false` inside a mode does nothing; it belongs under the top-level `map_source:`. Triage once caused this by telling a user to edit "the mode with template: vacuum_clean_segment" when they had none, so quote the user's own mode back to them with the full corrected YAML.

Sources: [#133](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/issues/133).
