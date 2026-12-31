# Core Roborock cards get status and battery tiles from sensors

[#53](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/issues/53): core Roborock moved
status and battery from vacuum attributes to sensors, so generated cards lost both tiles. Every user
would have to find their own entity ids to write them by hand, and an option would add nothing that
`tiles`, `replace_config` and `remove` do not already give.

- Tile ids are `status` and `battery_level`, the ids of the attribute tiles, so existing overrides and
  styles apply. Attribute tiles still win when the vacuum has the attributes.
- The battery tile has no icon of its own: Home Assistant draws the level, and a user's registry icon
  wins. The status tile keeps the card's `mdi:robot-vacuum`, as the attribute tile has.
- No status mapping. A map in the card would need upkeep in every language and would override core's
  text once core adds the missing ones.
- With `append_tiles`, a hand-added status or battery tile without the generated id now has a generated
  one beside it. That is what `append_tiles` means, and hiding a generated tile because another shows
  the same entity would break cards that show an entity twice on purpose. Tell users in the changelog
  to use the generated id or `remove`.
- Every Roborock sensor pattern is anchored at the start of the unique id. Cards that showed the
  lifetime area or time in those tiles now show the run's.
