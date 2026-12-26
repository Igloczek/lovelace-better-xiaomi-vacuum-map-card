# The camera picker edits one field of a map source

Recorded: 2026-12-26.

Home Assistant takes the entire configuration from the editor's `config-changed` event. A picker test that checked only the new camera ID missed the loss of crop and room settings. Check the whole emitted `map_source` and the edit dialog's copy. A cleared picker has no usable source until a camera is selected again, so preserve the options through that intermediate edit and validate the completed selection. A static `image` must be removed when switching to a camera because the two sources are mutually exclusive.

Source: [PR #233](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/233).
