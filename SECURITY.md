# Security policy

## Report a vulnerability

Report it privately through
[GitHub's advisory form](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/security/advisories/new).
Please do not open a public issue, pull request or discussion about it. Leave out real access
tokens, addresses and other people's data; if you posted a token somewhere, revoke it in Home
Assistant first.

## Supported versions

Fixes go into the next release. Only the
[latest stable release](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/releases/latest)
is supported.

## Scope

- The card and its editor, as shipped in `xiaomi-vacuum-map-card.js`.
- The problem-report tool in `scripts/agent-report/` and its instructions, which read data from your
  Home Assistant and prepare a public report.
- This repository's build and release workflows.

Home Assistant, the vacuum and map integrations, and the original Xiaomi Vacuum Map Card have their
own trackers.

Test only against your own Home Assistant and devices. Do not probe other people's instances or
vendors' cloud services.
