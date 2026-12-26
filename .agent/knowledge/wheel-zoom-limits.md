# Wheel zoom limits and SVGMatrix precision

In [PR #240](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/240), Chromium and WebKit rounded the wheel ratio in SVGMatrix. Reconstructing the scale from the matrix left three +100 px steps at 0.5000000037252903×. A +300 px step after +13 px from 1× and a −100 px step from 95× crossed the bounds by enough for the transform to be rejected even with a 1e-9 tolerance.

Use the bounded wheel scale directly for the bounds check and the final transform. Its ratio to the current scale still determines translation about the pointer. Assert exact endpoints in `test/visual/zoom-anchor.spec.ts` because approximate assertions missed the first case.
