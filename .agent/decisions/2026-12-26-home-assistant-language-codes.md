# Accept Home Assistant language codes in the shared translation lookup

[PR #234](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/234) exposed a mismatch between
[Home Assistant’s language codes](https://github.com/home-assistant/frontend/blob/dev/src/translations/translationMetadata.json)
and the card’s translation filenames. Use exact aliases for `nb` → `nb-NO`, `zh-Hans` → `zh` and `es-419` → `es`.
The last one shares general Spanish until a regional translation exists.

The card picker reads the stored language before the card has a Home Assistant instance.
Resolving aliases in the dictionary covers that path, the live locale and an explicit `language`
override consistently. Existing values keep their meanings. Stripping subtags could select the
wrong Chinese script and would still miss Bokmål.
