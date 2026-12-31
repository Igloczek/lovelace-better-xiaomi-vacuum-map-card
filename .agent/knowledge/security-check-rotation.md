# Weekly security check: which section comes next

Recorded: 2026-12-31. Update this note at every weekly maintenance round.

The playbook's checklist (`.agent/oss/topics/security.md`) rotates sections 1 to 5, one a week. No round before 2026-12-31 recorded a section.

- 2026-12-31: section 1 (threat model, network, redaction, `SECURITY.md`). Next: section 2.

The card talks only to the Home Assistant it runs in (`hass` calls, and a `HEAD` request for a script already on the page). The sensitive path is the report tool (`scripts/agent-report/`), which handles a user's access token and prepares public text. A dashboard resource can be on another host, so its request must never carry the token. Users run the tool from `master`, so a merge there reaches them without a release.
