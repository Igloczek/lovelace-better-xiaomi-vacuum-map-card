# Entity coordinates in display and service data

Recorded: 2026-12-26.

An entity can supply predefined points and zones as a JSON state or an attribute list. The same array supplies both the icon position and the service selection. Numeric text needs conversion before adding zone endpoints for display. Converting the whole array would also change the types sent through `[[selection]]`, and truncating it would discard trailing repeats. Check the service call as well as the painted midpoint.

Source: [PR #236](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/236).
