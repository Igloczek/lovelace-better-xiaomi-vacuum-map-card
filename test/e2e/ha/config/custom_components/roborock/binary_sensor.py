"""Core Roborock's binary sensors whose unique ids contain `status_` and `battery_` (#53)."""

from __future__ import annotations

from homeassistant.components.binary_sensor import BinarySensorEntity
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddEntitiesCallback

from . import device_info


async def async_setup_entry(
    hass: HomeAssistant,
    entry: ConfigEntry,
    async_add_entities: AddEntitiesCallback,
) -> None:
    async_add_entities([FakeBinarySensor("water_box_carriage_status"), FakeBinarySensor("battery_charging")])


class FakeBinarySensor(BinarySensorEntity):
    _attr_should_poll = False
    _attr_has_entity_name = False
    _attr_is_on = True
    _attr_device_info = device_info()

    def __init__(self, key: str) -> None:
        self._attr_unique_id = f"{key}_fake_roborock"
        self._attr_name = f"Fake Roborock {key.replace('_', ' ')}"
