# Number selected rooms only where the platform follows the order

Recorded: 2026-11-14. Updated: 2026-12-21.

Selected rooms show their click order only for platforms that make the vacuum clean in the order sent (`cleaning_order`, set in the Valetudo, ValetudoRE and roomba_plus templates); elsewhere a checkmark. A commit that turned numbers on by default was reverted, because numbers on a vacuum that plans its own route promise an order it does not keep.

1.0.5 tried a one-room-at-a-time script recipe for vacuums that ignore order; 1.0.7 removed it after an agent had "fixed" Viomi room order with a script and automation in the maintainer's own Home Assistant. That fixed one installation only and led to the rule "Fixes are for every user" (now in the playbook's `topics/autonomy.md`). Unverified ideas left out for lack of a device: `clean_order_mode: 1` for Roborock and `send_command` `app_segment_clean`, `ordered: 1` for Roomba core. See [cleaning-order-per-integration](../knowledge/cleaning-order-per-integration.md).

The card will not send rooms one at a time to force an order either (maintainer, 2026-11-14): the added complexity outweighs the value. Do not propose a room queue, a per-room driver or a script recipe; point users to `cleaning_order` and [Cleaning order per platform](../../docs/platforms.md#cleaning-order-per-platform).

Sources: [PR #27](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/27), [PR #29](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/29), [PR #36](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/36).
