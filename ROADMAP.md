# Roadmap

What this fork plans to work on next. The current state of the card is described in the
[README](README.md); released changes are in [CHANGELOG.md](CHANGELOG.md); the differences from
upstream are in [FORK.md](FORK.md).

## How to propose work

Open an issue on the fork tracker with the platform and Home Assistant version involved, the
configuration that shows the problem, and what you expected instead. A change is only planned when it
can be checked on one real Home Assistant instance: either by a fixture that reproduces the report or
by the behaviour being observable in the UI. Vendor behaviour that needs the physical robot stays out
until someone can provide that evidence.

Every change is expected to come with a test that fails first, pass the repository gates, and be
reviewed before release. See [CONTRIBUTING.md](CONTRIBUTING.md) for the local workflow.

## Next

- **Roborock status and battery templates.** The generic duration handling is in place; the
  Roborock-specific tile templates need a real Roborock-core registry dump (the `unique_id`
  patterns and the status strings) before the regexes can be trusted.
- **Smaller stacked horizontal cards.** Now that a narrow horizontal card stacks, `min_columns: 9`
  is no longer needed to keep the map usable; letting a stacked card take a third or half of a
  section would give owners of a compact dashboard a smaller card, at the cost of a taller,
  scrolling one.

## Later

- **Templated predefined selections.** Dynamic selections currently come from an entity's state or
  attribute. Supporting Jinja templates would be a large change and needs a concrete use case that
  entity-backed selections cannot serve.
- **Valetudo JSON map source and icons.** Large and platform-specific; needs a Valetudo instance or
  a captured fixture before it can be tested.
- **Ecovacs SVG viewbox handling.** Needs an Ecovacs SVG camera fixture.
- **Delayed start.** An automation or script does this better than the card.
- **Hand icon and tile actions to Home Assistant.** They run through `custom-card-helpers`'
  `handleAction`, which (as of 2.2.1) knows no `assist` action and ignores an action-level
  `entity` for `more-info`; the card already patches `perform-action` in. Firing Home Assistant's
  `hass-action` event would support every current and future action type, but the card wraps
  `callService` to show a failed call, so it needs a way to keep that feedback first.
- **Drop `custom-card-helpers`.** Only its types, `fireEvent`, `forwardHaptic`, `hasAction` and
  `handleAction` are used; small local helpers would remove a dependency whose action types lag
  Home Assistant's.

## Fixes and code health

Each needs a test that fails first. Items marked *needs council* touch the API (see AGENTS.md).

- **Stale preset generation** (`src/card/presets.ts` `setPresetIndex`): drop a late icon/tile
  generation whose preset or generation token is no longer current, keep a mode picked meanwhile,
  skip the generation while `hass` is missing, and catch the last `.then`.
- **Manual point and path in vacuum coordinates** (`src/model/map_objects/manual-point.ts`,
  `manual-path.ts`): convert at the tap, as `ManualRectangle` does, so a resize or a new camera
  frame does not move the target.
- **Validate runtime calibration** (`src/card/presets.ts` `getCalibration`/`updateCalibration`):
  catch the `JSON.parse` of an `unavailable` entity and accept only 3–4 finite, non-degenerate
  points; otherwise show the invalid-calibration warning. *Needs council* (accepted values).
- **Exported mode variables** (`src/model/map_mode/map-mode.ts` `toMapModeConfig`): export
  `variables` as written instead of cutting two characters from each end.
- **Zoom anchor on a rotated map** (`src/pinch-zoom/pinch-zoom.ts` `scaleTo`, wheel, pinch): take
  the origin from the content's centre so 90°/270° zoom stays under the pointer.
- **Action handler options on a reused element** (`src/action-handler-directive.ts` `bind`): read
  the options at each update, so a conditional icon keeps its own double tap and no tap delay.
- **Run button double-tap delay** (`src/card/render.ts`, `src/card/run.ts`): bind the debug double
  tap only with `debug: true` and show its output on the card. *Needs council* (gesture change).
- **Scope the editor's static-config and service-call requests** (`src/editor.ts`,
  `src/card/events.ts`, `src/card/run.ts`): reuse the rooms request's entity/request id, and answer
  a failed generation with an error.
- **Release a zone dragged off the map** (`src/model/map_objects/manual-rectangle.ts`): end the drag
  on a `mousemove` with no button pressed (or pointer capture).
- **Idle state updates** (`src/xiaomi-vacuum-map-card.ts` `hass` setter, `src/card/active-run.ts`,
  `src/card/live-path.ts`): skip storage reads when the vacuum and position states did not change,
  and replace the per-update 100 ms view-restore timer with a direct restore.
- **Keyboard and screen-reader access** (`src/card/render.ts`, `src/components/*`): `role`,
  `tabindex`, a localized name and Enter/Space on every control; a keyboard path for map
  selections decided separately.
- **One language per card** (`src/card/presets.ts`, `src/xiaomi-vacuum-map-card.ts`): pass
  `config.language ?? hass.locale.language` to the mode and icon/tile generators.
- **Malformed input reported, not thrown** (`src/components/icons-wrapper.ts`, `src/card/actions.ts`,
  `src/components/tile.ts`, `src/card/events.ts`, `render()` before `hass`): coerce menu values,
  report a bad `jsonify` value, return nothing without `hass`. *Needs council* for the `precision`
  range and the out-of-range `map_mode.set` index.
- **Crop in the view maths** (`src/card/map-view.ts` `centreConfiguredView`, `setRotation`): add
  the `map_source.crop` offsets so `map_view`, reset and rotation pivot match the docs.
- **Mode ids that are not segments** (`src/card/selection.ts`, `src/card/rooms.ts`,
  `rand256_valetudo_re.json`): let a ROOM mode say its ids are zones or spots, so camera rooms and
  the stale audit leave them alone. *Needs council*.
- **Template defects** (`BenjaminPaap_myneato.json` menu `type`, `romedtino_simple-wyze-vac.json`
  `max_selection`, `Tasshack_dreame-vacuum.json` `cleaning_count` unit) and a test that rejects
  unknown template keys. *Needs council* (generated defaults).
- **Room detection cost** (`src/model/room-color-detector.ts`, `src/card/rooms.ts`): keep only the
  image size instead of the RGBA buffer, then measure on a phone whether the trace needs a worker
  or chunking.
- **Any CSS colour in the theme** (`src/model/room-pill-palette.ts` `parseCssColor`): normalise
  `hsl()`, names and `color-mix()` through the browser before parsing.
- **Nullable early state** (`src/xiaomi-vacuum-map-card.ts` `!` fields, `_getCurrentPreset`, DOM
  getters): type them as possibly missing and fix what the compiler lists, one area at a time.
- **Module split** (`src/xiaomi-vacuum-map-card.ts` tap handling and `render()` side effects,
  `src/card/selection.ts` room building, `src/model/room-color-detector.ts`, `src/utils.ts`): one
  module per pull request, state changes moved to `willUpdate`.
- **Test gaps**: a four-point calibration, a cropped map, zoom on a rotated map, WebKit gestures,
  keyboard use of a control, a resize between a point tap and Start, and the always-skipped
  `test/smoke.test.ts`.
- **Browser suites** (`test/visual/*.spec.ts`, `test/e2e/specs/*.spec.ts`, both Playwright
  configs): replace `waitForTimeout` with conditions and run every spec in WebKit unless excluded.

## Postponed, with unblock conditions

| Item | Why it waits | Unblocks when (data request) |
|---|---|---|
| Roborock status/battery tiles | The templates need the integration's real registry entries | A scrubbed Roborock-core registry dump and a status string sample are available ([#53](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/issues/53)) |
| Templated predefined selections | No concrete use case and a large Jinja subscription change | A report that entity-backed selections cannot serve ([#48](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/issues/48)) |
| Valetudo JSON map / icons | No Valetudo instance to verify | A captured map fixture or a Valetudo instance ([#50](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/issues/50)) |
| Ecovacs SVG viewbox | No Ecovacs fixture | An Ecovacs SVG camera capture ([#51](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/issues/51)) |
| Delayed start | A script or automation is the better place | A product reason that belongs in the card |
| Collapse map | `card-mod` and conditional cards already cover it | It becomes free alongside another layout change |
| Non-admin MQTT (#966) | Needs a non-admin Home Assistant user and an MQTT broker to verify | A report with that setup ([#52](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/issues/52)) |

## Known limitations

Accepted in the 1.0 line, each with what would fix it:

- An icon or tile whose action is an integration's own service (`xiaomi_miio.vacuum_clean_segment`,
  `roborock.*`, `dreame_vacuum.*`) shows the check when Home Assistant accepts the call, even if the
  vacuum it names is `unavailable` and was skipped: the card only says "nothing changed" for an
  entity service of the targets' own domain, where the skip is certain. Checking the preset's vacuum,
  as the run button does, when the call targets it would close this.
- Two same-coloured rooms whose fills touch with no wall or gap between them cannot be split from
  the pixels: the map has to draw the boundary. This is the plain per-room trace's behaviour; the
  card does not guess.
- A room the camera publishes with its own outline keeps that outline where the colours cannot
  confirm a better shape: only part of the room drawn in a room colour, its colour running on into
  an open-plan neighbour, or a doorway strip that runs more than a few pixels past the outline's
  bounding box. Such a room is drawn as the integration publishes it (for Valetudo's MQTT Vacuum
  Camera, a convex hull). A wider trace window for outline rooms would cover the doorway case.

## Open questions and risks

- **HACS to Marketplace.** Home Assistant 2026.11 blocks the HACS integration and migrates installs
  to the Marketplace. Keep `hacs.json` accurate for older releases while the Marketplace path is the
  one that gets exercised.
- **Vendor-specific ordering.** The card can show the cleaning order and send selections in click
  order; whether a platform honours that order is vendor behaviour and cannot be promised here.
- **Real-device coverage.** Camera request rates, map refresh timing and long-name layouts are
  proven on a local Home Assistant with a fixture camera. Firmware quirks that change snapshot
  timing or room metadata need a report with logs.
- **Frontend internals.** The card relies on a few non-public frontend details: editor detection
  walks `hui-card[preview]`, `hui-section[preview]` and `hui-card-preview`, configuration errors
  render `hui-error-card`, the hold ripple is `ha-ripple`, and toasts use `hass-notification`. The
  pinned end-to-end suite catches a rename when the image is bumped.
- **Test environment drift.** The end-to-end suite pins Home Assistant 2026.11.0; new frontend
  releases can remove elements or change layouts, so re-run the suite when bumping the image.
