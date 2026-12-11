# Checking text centring by pixels; WebKit rounds the baseline

Recorded: 2026-11-16.

Pill text is centred on its letters with `text-box: trim-both cap alphabetic` (Safari 18.2+, Chrome 133+). WebKit rounds the baseline, so glyphs land up to 0.75 px low; the e2e ink-centre check allows WebKit 1.5 px. Text in the Home Assistant macOS app looks about 2 px low and neither Playwright engine reproduces it. Check centring with `test/support/ink-centre.ts`, which reads where the letters are drawn, not box metrics.

Sources: [PR #69](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/69).
