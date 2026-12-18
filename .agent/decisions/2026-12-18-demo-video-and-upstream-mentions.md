# Demo video only for changes it shows; one mention per upstream reporter

Decided: 2026-12-18, by the maintainer.

Decision: a stable release re-records the README demo video only when the change shows in the video
itself; "when in doubt, re-record" still holds for changes that might show. `check:demo-video` is
unchanged: pass `--no-ui-change` with a reason when nothing shows. In the #170 tracking issue each
upstream reporter is @-mentioned at most once, ever, in the release comment only (the table names
them without `@`), next to a direct link to their report and what the release does about it. That
comment goes through the `oss-issue` gate (`oss_issue.ts post`, which accepts such a mention since
playbook v1.14.0 and refuses anyone the maintainer's account mentioned before); people mentioned
before, or beyond the cap of two, are named without `@`. Any other gate refusal goes to the
maintainer; the post is never split, trimmed of people or sent around the gate.

Why: the old rule asked for a re-recording on any visible card change, even one the video cannot
show. One mention that answers the person's own report is useful, not spam; mentioning the same
people again, or anywhere else, is.
