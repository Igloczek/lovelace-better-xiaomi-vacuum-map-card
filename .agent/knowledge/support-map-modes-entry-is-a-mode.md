# Support: each `map_modes` entry is a separate mode

Recorded: 2026-11-27. Updated: 2026-12-14 (the user-facing answer is now the FAQ entry "I added an option and now the card opens in a different mode called "Rooms"").

A recurring mistake: users add `room_names` (or another per-mode option) as a new `- template: vacuum_clean_segment` entry instead of inside their existing ROOM mode, and the new mode takes over with the template's name ("Rooms"). Related: `room_labels: false` inside a mode does nothing; it belongs under the top-level `map_source:`. Triage once made this worse by telling a user to edit "the mode with template: vacuum_clean_segment" when they had none, so quote the user's own mode back to them with the full corrected YAML.

Sources: [#133](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/issues/133).
