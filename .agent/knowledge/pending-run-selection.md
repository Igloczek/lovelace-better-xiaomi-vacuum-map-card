# A pending run and a fresh selection can coexist

Recorded 2026-12-26 from [PR #239](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/239) and [PR #248](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/248).

A template can finish on a different floor. Capture the map with the submitted rooms or zones, but read the vacuum baseline at dispatch because its state can change during rendering. If Start has no floor ID, check the original camera again at dispatch. Never overwrite an ID known at Start. Test with two cameras reusing room ids so a misplaced run is visible.

Preset and mode indices can match again after a round trip. Track fresh selections across clears, switches and camera replacements for rooms. A zone drawn before the preset controls finish loading already belongs to that preset. Preserve it through generation so automatic clearing can still remove it on acceptance. Edits, repeat changes and rebuilds that retain the selection still belong to the pending run. Treating them as fresh leaves submitted rooms or zones ready to send again and can overlay editable zones on the run. With automatic clearing enabled, only a fresh selection survives acceptance. Only submitted rooms get run numbers.
