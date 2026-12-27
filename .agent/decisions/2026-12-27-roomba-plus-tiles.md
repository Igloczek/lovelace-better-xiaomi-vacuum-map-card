# Bind Roomba+ default tiles to the selected vacuum

[PR #255](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/255) adds automatic
`battery_level`, `current_room`, `mission_progress`, `bin_present` and `bin_full` tiles. Manual tiles
require each user to find their entity IDs. Existing tile overrides already provide control over
which defaults appear. The common battery attribute takes precedence when present.

[Roomba+](https://github.com/johnnyh1975/ha_roomba_plus/tree/5608222a56e984cb30563d2740d3af9bb5256233/custom_components/roomba_plus)
uses the vacuum registry ID followed by an underscore and a sensor key. Match that prefix literally
and the entire key on enabled sensors on the same device. Device membership alone cannot distinguish
two robot IDs, a suffix can match a part battery, and splitting on underscores assumes a robot ID
format. Omit sensor tiles without the vacuum identity. The two bin attributes are independent of
sensor discovery.

In synthetic registry tests the original pattern picked another robot’s 12% instead of the selected
robot’s 81% when both shared a device. A button with the battery unique ID could also supply the
reading when the battery sensor was absent. Only the sensor domain is eligible.

Hide room and progress independently on unknown or unavailable readings. Zero is valid, and
Roomba+ can retain progress after cleaning, so vacuum activity would be the wrong visibility test.

Defer shorter room and progress labels. Home Assistant supplies translated names and respects
user renames. Reconsider if the reporter finds those titles too long on a narrow card.
