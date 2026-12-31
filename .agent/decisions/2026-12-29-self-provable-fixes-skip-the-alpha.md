# Fixes we can prove ourselves ship without the reporter's confirmation

Decided: 2026-12-29, by the maintainer. The standing rule is the playbook's direct path in `topics/reported-fixes.md` ([oss-autopilot #78](https://github.com/Igloczek/oss-autopilot/pull/78), which quotes the maintainer); this note records how it applied here.

Decision: a pure software or logic fix whose failure our own red-first test reproduces, and which does not depend on a vacuum, account or setup we lack, merges and ships once reviewed and green. An alpha that is already out does not hold it, unless someone says that alpha still fails.

Applied to IoannisArmamentos's nine pull requests #231, #232 and #234 to #240 (merged as #245 to #253, shipped in v1.26.0). Their pull request bodies and ledgers still say to wait for the contributor to confirm an alpha; they were written before this decision, which replaces that condition. The contributor had not replied about any of the alphas. #258 was not part of it: its reporter confirmed the alpha.

Why: these are card logic (templates, repeat limits, language codes, saved zones, preset conditions, room outlines, live path, selection, wheel zoom), so a contributor's test adds no evidence our tests lack, and waiting only delays users.

Narrows: [alpha before merge for reported fixes](2026-12-13-alpha-before-merge-for-reported-fixes.md), which still holds for everything else.
