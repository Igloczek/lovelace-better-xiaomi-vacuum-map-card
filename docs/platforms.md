# Supported vacuum platforms

*Better Xiaomi Vacuum Map Card* carries the upstream platform templates with five changes:
duration tiles convert from the unit the sensor reports, the Deebot total cleaning time has its
own `tile_id` (`total_cleaning_time`) so it is no longer dropped, Roomba+ has
[tiles](templates/johnnyh1975RoombaPlus.md#tiles), core Roborock has
[status and battery tiles](templates/Roborock.md#tiles), and the templates whose integration follows the
room order set [`cleaning_order`](#cleaning-order-per-platform). A
platform page lists the templates it provides, the entities the card discovers and the service
calls it uses. Set the platform in a preset with `vacuum_platform` and leave everything else as the
page shows.

## Supported vacuum platforms

Following vacuum platforms are supported out of the box at this moment:

- [`Xiaomi Miio`](templates/xiaomiMiio.md)
- [`Roborock`](templates/Roborock.md)
- [`humbertogontijo/homeassistant-roborock`](templates/humbertogontijoHomeassistantRoborock.md)
- [`Tasshack/dreame-vacuum`](templates/tasshackDreameVacuum.md)
- [`rand256/ValetudoRE`](templates/rand256ValetudoRe.md)
- [`Hypfer/Valetudo`](templates/hypferValetudo.md)
- [`marotoweb/viomi SE`](templates/marotowebViomise.md)
- [`tykarol/ViomiVacuumV8`](templates/tykarolViomiVacuumV8.md)
- [`KrzysztofHajdamowicz/miio2`](templates/krzysztofHajdamowiczMiio2.md)
- [`send_command`](templates/sendCommand.md)
- [`al-one/Xiaomi MIoT`](templates/alOneHassXiaomiMiot.md) (additional manual configuration required)
- [`Neato`](templates/neato.md)
- [`Roomba`](templates/roomba.md)
- [`DeebotUniverse/Deebot-4-Home-Assistant`](templates/DeebotUniverseDeebot4homeAssistant.md)
- [`romedtino/simple-wyze-vac`](templates/romedtinoSimpleWyze.md)
- [`BenjaminPaap/home-assistant-myneato`](templates/BenjaminPaapMyNeato.md)
- [`CoderAS-ru/hass-neatsvor`](templates/CoderASruNeatsvor.md)
- [`johnnyh1975/ha_roomba_plus`](templates/johnnyh1975RoombaPlus.md)

## Platform detection

A card added from the card picker takes its `vacuum_platform` from the vacuum's integration:

| Integration       | `vacuum_platform`                        |
|-------------------|------------------------------------------|
| `xiaomi_miio`     | `Xiaomi Miio`                            |
| `roborock`        | `Roborock`                               |
| `dreame_vacuum`   | `Tasshack/dreame-vacuum`                 |
| `xiaomi_miot`     | `al-one/hass-xiaomi-miot`                |
| `neato`           | `Neato`                                  |
| `roomba`          | `Roomba`                                 |
| `deebot`          | `DeebotUniverse/Deebot-4-Home-Assistant` |
| `roomba_plus`     | `johnnyh1975/ha_roomba_plus`             |

The `roborock` domain is used both by the core Roborock integration and by the older custom
`humbertogontijo/homeassistant-roborock` integration, and Home Assistant does not tell them apart;
the card picks the core `Roborock` template, so a user of the custom integration switches the
platform in the editor. Any other integration, including Valetudo over MQTT, gets `Xiaomi Miio` as
before; change it in the editor. The setting is only a starting point and is written into the card's configuration.

## Cleaning order per platform

Rooms are sent in the order you tap them, but only some integrations make the vacuum clean them in
that order. The card numbers the selected rooms only on those. Everywhere else the vacuum chooses
its own route and a selected room shows a checkmark instead of a number. A mode can show the numbers with
`cleaning_order: true`, which does not change the order the vacuum cleans in
([cleaning order](configuration.md#cleaning-order)).

| Template | Numbered (order followed) | Why |
|---|---|---|
| `rand256/ValetudoRE` segments | yes | `segmented_cleanup` sends Roborock's `clean_order_mode: 1` |
| `Hypfer/Valetudo` | yes | Sends `customOrder: true`; Valetudo follows it on Roborock and Dreame robots, not on Viomi or Midea |
| `johnnyh1975/ha_roomba_plus` clean room | yes | Sends `ordered: true` |
| `Xiaomi Miio`, `Roborock`, `send_command`, `humbertogontijo/homeassistant-roborock` | no | `app_segment_clean` without `clean_order_mode`: the robot plans its own route |
| `Tasshack/dreame-vacuum` | no | Newer models clean in the sequence stored on the robot, not the order sent |
| `marotoweb/viomi SE`, `tykarol/ViomiVacuumV8`, `KrzysztofHajdamowicz/miio2` | no | Viomi has no order field; the V8 cleans in its own order |
| `romedtino/simple-wyze-vac` | no | The integration sorts the rooms into map order |
| `DeebotUniverse/Deebot-4-Home-Assistant`, `Roomba`, `Neato`, `BenjaminPaap/home-assistant-myneato` | no | Not known to follow the order (Roomba core omits iRobot's `ordered`) |
| `al-one/Xiaomi MIoT`, ValetudoRE go-to | no | One room per call, so there is no order |
| Any mode with its own `service_call_schema` | no | The card cannot know what the call does; set `cleaning_order: true` if it follows the order |

[Adding a new platform](../CONTRIBUTING.md#adding-new-platform). Platform templates are shared with
upstream, so platform requests go to the
[upstream tracker](https://github.com/PiotrMachowski/lovelace-xiaomi-vacuum-map-card/issues/new?labels=new+platform&template=new_platform_request.yml).

## Rotated zones per platform

A zone can be turned (`vacuum_clean_zone_rotatable`, selection type
[`MANUAL_ROTATABLE_RECTANGLE`](configuration.md#supported-selection-types)) only where the robot
cleans the four corners it is given. The card keeps every other platform on axis-aligned zones.

| Template | Rotatable | Why |
|---|---|---|
| `tykarol/ViomiVacuumV8` | yes | `viomi_vacuum_v8.clean_area` passes the four corners to the robot |
| `KrzysztofHajdamowicz/miio2`, `marotoweb/viomi SE`, `al-one/Xiaomi MIoT` (Viomi models) | yes | The robot's own `set_zone` takes four corners; the card sends it through `vacuum.send_command`. Verified on a Viomi V8 (`viomi.vacuum.v8`) through al-one/Xiaomi MIoT |
| `Tasshack/dreame-vacuum` | no | `vacuum_clean_zone` takes `[x1, y1, x2, y2]` and sorts it into a box |
| `Hypfer/Valetudo` | no | Every robot backend (Viomi included) uses only two of the four points and rebuilds a box |
| Roborock-based templates and the rest | no | The zone command is a box |

## Area outlines per integration

A `ROOM` mode that cleans Home Assistant areas (`vacuum.clean_area`) draws each area with the camera
rooms it is mapped to only where the card knows how the vacuum integration's segment ids relate to
the map camera's room ids ([area outlines](configuration.md#area-outlines)). This depends on the
vacuum's integration, not on the card's platform template.

| Vacuum integration | Outlines | Verified |
|---|---|---|
| Roborock (core `roborock`) with `roborock_custom_map` | yes; the "Selected map" select picks the floor | ids from issue #120's data; end-to-end against a simulated Roborock |
| `Tasshack/dreame-vacuum` | yes; on several maps only room numbers unique across maps | from the integration's source only |
| Valetudo over MQTT (core `mqtt`) | yes | from the integration's source only |
| Ecovacs (core), Matter, template vacuum, and integrations without areas | no; configured icons only | - |

## Getting coordinates

Setup platforms make it easier to retrieve vacuum coordinates for zones, points and room outlines
without a separate coordinate tool. The [setup platforms guide](templates/setup.md#getting-coordinates)
walks through the editor picker and the copy button.

The platform pages themselves are unchanged from upstream. A template is only claimed as tested
when a fixture or a real instance backs it; see [how work is planned and
verified](../ROADMAP.md#how-to-propose-work) for what that means for hardware-specific features.
