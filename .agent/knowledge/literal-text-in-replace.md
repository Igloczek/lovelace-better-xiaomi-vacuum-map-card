# Text inserted with `replace` needs a function

Recorded: 2026-12-31.

`String.replace` and `replaceAll` read `$&`, `$$` and similar in a replacement string as patterns, so an attribute name or template value holding them changes. Insert such text through a function (`.replace("{1}", () => text)`).

`localize()` fills only one placeholder. A message with two fills the second itself, as `describeCalibrationProblem` in `src/card/render.ts` does, so a fix in `localize()` alone does not cover it: 1.26.0 shipped with the calibration warning still wrong.

Source: [issue #242](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/issues/242), first part in [PR #250](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/250).
