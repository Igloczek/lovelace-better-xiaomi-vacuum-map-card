# How a card control reports its work

Recorded: 2026-12-13 (moved from `AGENTS.md`; the history and timings are in `decisions/2026-12-03-feedback-on-the-card.md`).

- Feedback about a card action shows on the card, at the control that started it, never only in a Home Assistant toast or snackbar (easy to miss on a tall dashboard or a phone).
- Every control changes state while it works and when it finishes, with the care of the run button. The busy state says what is happening; the result says how it went (done, nothing changed, or the failure and its reason), stays long enough to read, then the control returns to rest. Labels, a live region and the keyboard work; reduced motion is respected. Spinning an icon is not enough.
- The result shows as soon as the data allows: decide from the service call's answer and the state already present, with no fixed waits. Measure before adding a delay; a remaining timeout is a safety bound for a call that never answers.
