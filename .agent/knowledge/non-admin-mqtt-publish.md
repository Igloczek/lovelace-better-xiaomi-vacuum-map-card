# Non-admin users cannot start MQTT vacuums (Home Assistant 2026.10+)

Recorded: 2026-11-16.

Since Home Assistant 2026.10 `mqtt.publish` requires an administrator. On MQTT vacuums (Valetudo, Dreame over MQTT) a non-admin dashboard user pressing Start gets "Unauthorized" (upstream #966); a script the non-admin starts fails the same way, only self-triggered automations are unaffected. Whether the card can offer a supported path (an action non-admins may call, such as `vacuum.send_command`) or must document the limitation is open until someone with a non-admin user and a broker reports (#52).

Sources: [#52](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/issues/52).
