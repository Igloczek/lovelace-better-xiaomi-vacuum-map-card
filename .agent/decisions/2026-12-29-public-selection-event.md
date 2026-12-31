# Public outbound selection event (`better-xiaomi-vacuum-map-card-selection`)

Recorded: 2026-12-29. Revised 2026-12-31, before any release: empty states are announced.

Companion cards on the same Home Assistant dashboard (such as an integration's per-run start dialog) need to know which rooms or map selections the user picked on this card without forcing a second selection, sharing a server-global helper entity across devices, or scraping private card state.

The card always emits a bubbling, composed `CustomEvent` named `better-xiaomi-vacuum-map-card-selection` from the card element whenever its selection changes while connected and outside the editor preview (`!isInEditor`), with no configuration option. Naming follows the fork's public element and storage prefix (`better-xiaomi-vacuum-map-card`), keeping it strictly separate from the internal `better-map-card-*` editor window protocol.

`event.detail` carries `{ entity, camera, preset_index, preset_name, action_handler_id, selection_type, selection, repeats }`, read from the active preset rather than top-level `config`. `selection` is a defensively cloned array of raw, unrepeated, usable items (room ids in tapped order with `id_type` applied, excluding stale/unsendable rooms; zone, path, and point coordinates without `RepeatsType.REPEAT` duplication or `RepeatsType.INTERNAL` repeat elements), while `repeats` is exposed separately. `ll-custom` repeat actions (`repeats.increment`, `repeats.decrement`, `repeats.set`) notify selection changes alongside the UI button.

The invariant is that the last event from a card describes what that card shows now. Every attach and every new identity (`entity`, `camera`, `preset_index`, `action_handler_id`) is announced once, **even when empty**, as soon as the preset is set up; until then an empty state is held back, while a real selection is sent at once. The first version stayed silent for an empty card. The reporter's `window` listener then kept the old rooms whenever Home Assistant replaced the card element (another page and back, saving the dashboard), which could clean rooms nobody had selected.

The announcement of an attach is asynchronous, so a companion later in the same view is already listening. Leaving an identity with a selection first emits a clear (`selection: []`) for it. Unchanged refreshes emit nothing.

Rejected: an event on disconnect (a detached element cannot bubble to `window`, and layout moves would wipe a companion's rooms) and an instance id in the payload (`event.composedPath()[0]` identifies the card). A query event for late listeners stays a possible addition. A live card whose config becomes invalid sends no clear.

Behaviour is in [FORK.md](../../FORK.md#public-selection-event) and [docs/configuration.md](../../docs/configuration.md#selection-event).

Sources: [Issue #259](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/issues/259).
