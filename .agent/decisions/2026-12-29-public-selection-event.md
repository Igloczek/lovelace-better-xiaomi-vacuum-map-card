# Public outbound selection event (`better-xiaomi-vacuum-map-card-selection`)

Recorded: 2026-12-29.

Companion cards on the same Home Assistant dashboard (such as an integration's per-run start dialog) need to know which rooms or map selections the user picked on this card without forcing a second selection, sharing a server-global helper entity across devices, or scraping private card state.

The card always emits a bubbling, composed `CustomEvent` named `better-xiaomi-vacuum-map-card-selection` from the card element whenever its selection changes while connected and outside the editor preview (`!isInEditor`), with no configuration option. Naming follows the fork's public element and storage prefix (`better-xiaomi-vacuum-map-card`), keeping it strictly separate from the internal `better-map-card-*` editor window protocol.

`event.detail` carries `{ entity, camera, preset_index, preset_name, action_handler_id, selection_type, selection, repeats }`, read from the active preset rather than top-level `config`. `selection` is a defensively cloned array of raw, unrepeated, usable items (room ids in tapped order with `id_type` applied, excluding stale/unsendable rooms; zone, path, and point coordinates without `RepeatsType.REPEAT` duplication or `RepeatsType.INTERNAL` repeat elements), while `repeats` is exposed separately. `ll-custom` repeat actions (`repeats.increment`, `repeats.decrement`, `repeats.set`) notify selection changes alongside the UI button.

Emissions are deduplicated per card so `rebuildSelection()` refreshes do not spam listeners, and an initial empty state on boot does not emit. When a preset or config switch changes identity (`entity`, `camera`, `preset_index`, `action_handler_id`) while the previous identity had a non-empty selection, the card first emits a clear event (`selection: []`) for the previous identity. Disconnect resets the deduplication state without dispatching on `window`; reconnecting with a non-empty selection announces once. A late-mounter query event is deferred as a strictly additive future option if real-world usage calls for it.

Behaviour is in [FORK.md](../../FORK.md#public-selection-event) and [docs/configuration.md](../../docs/configuration.md#selection-event).

Sources: [Issue #259](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/issues/259).
