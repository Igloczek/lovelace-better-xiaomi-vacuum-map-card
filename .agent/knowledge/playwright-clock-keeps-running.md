# Playwright's page clock keeps running in real time after a fast-forward

Recorded: 2026-12-10.

A fast-forwarded Playwright page clock still runs in real time, so a check like "nothing said before 15 s" can cross 15 s on a loaded runner before it is read (flaky `card-feedback.spec.ts`). Measure from the press (page time read just before it), pause the clock at the instant to check, then resume. In the same PR a Vitest garbage-collection check that ran one GC one event-loop turn after dropping a snapshot failed 3 of 60 times under load; it now collects after several turns.

Sources: [PR #198](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/198).
