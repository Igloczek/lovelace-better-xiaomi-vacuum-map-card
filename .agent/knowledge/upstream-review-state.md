# Upstream review: reviewed through 2026-12-31

Recorded: 2026-12-14. Updated: 2026-12-31. Update this note at every weekly upstream review.

Upstream `master` is `045c3ac9` (2026-06-24, v2.4.1), unchanged; no published advisories. Every upstream pull request and issue updated up to 2026-12-31 was reviewed; the next round starts from activity after that date and from PR numbers above #989.

From the 2026-12-31 round (#980 to #989, and #938 updated):

- #989 (French): its 17 new texts and two corrections imported; the rest of `fr.json` still lacks the fork's own texts.
- #988 (`nb`, `zh-Hans`, Latvian): already in the fork ([language codes](../decisions/2026-12-26-home-assistant-language-codes.md); `lv` was registered earlier).
- #987 (vacuum without a device): not needed. `src/entity-registry.ts` returns no related entities when the vacuum has no device, so unrelated entities are never picked up.
- #980 (quick preset switching), #981 (repeats), #985 (editor camera and vacuum) and #938 (malformed entity selections): the fork has its own fixes (#245, #247, #244, #250).
- #982 (template errors and open subscriptions), #983 (selections from entities), #984 (variable names in the static config) and #986 (falsy condition values, missing entities): already handled in `templating.ts`, `watched-entities.ts`, `map-mode.ts` and `conditions.ts`.

From the 2026-12-14 round:

- #977 (tile values of unavailable entities): the fork already dropped the unit for numeric tiles; the remaining case (a `unit` tile without `multiplier`/`precision`, and "Unknown" for an attribute of an unavailable entity) was imported.
- #974 (Slovenian) and #975 (Chinese editor actions): imported; Slovenian keys the fork removed (`popups.*`, `calibration_source.none_provided`) were dropped.
- #978 (unavailable map or calibration source): not imported. The fork already explains the calibration problem ("<entity> is unavailable", `test/regressions/runtime-calibration.test.ts`) and keeps the last map on the canvas while the camera has no `entity_picture`, where upstream would show the disconnected placeholder.
- #979 (disable controls while the vacuum is unavailable or unknown): not imported. The fork refuses at the control with feedback instead of hiding or disabling controls, and treats `unknown` as reachable (see `unavailable-vacuum-skipped.md`, `card-action-feedback.md`).
- #973 (rooms from the camera without generated config): the fork already builds rooms from camera metadata (FORK.md "Automatic room mapping", "Generated defaults") and copies the frozen mode list (FORK.md "Editor room-config path").
- Issues #972, #771, #932 (room config generation), #963 (time attributes), #843 (rotation): already fixed in the fork.
- Upstream PR #976 was opened there by mistake from this fork on 2026-12-10 and closed within a minute; the upstream maintainer objected. Nothing may be opened upstream.

Sources: [fork PR for this round](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pulls?q=head%3Afix%2Fupstream-review-2026-12-14).
