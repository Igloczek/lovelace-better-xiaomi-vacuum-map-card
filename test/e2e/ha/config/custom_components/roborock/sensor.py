"""Core Roborock's status and battery sensors, with the look-alikes that share their unique ids (#53).

Core publishes both as sensors with the unique id `<key>_<serial>`, not as vacuum attributes. The
lifetime total's id contains the run's key, as on a real device; `binary_sensor.py` has the rest.
"""

from __future__ import annotations

from homeassistant.components.sensor import SensorDeviceClass, SensorEntity
from homeassistant.config_entries import ConfigEntry
from homeassistant.const import PERCENTAGE, EntityCategory, UnitOfArea
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddEntitiesCallback

from . import device_info


async def async_setup_entry(
    hass: HomeAssistant,
    entry: ConfigEntry,
    async_add_entities: AddEntitiesCallback,
) -> None:
    async_add_entities(
        [
            FakeSensor("total_cleaning_area", 4321, unit=UnitOfArea.SQUARE_METERS),
            FakeSensor("cleaning_area", 17.5, unit=UnitOfArea.SQUARE_METERS),
            FakeSensor(
                "status",
                "segment_cleaning",
                device_class=SensorDeviceClass.ENUM,
                options=["charging", "segment_cleaning", "segment_mopping"],
            ),
            FakeSensor("battery", 81, unit=PERCENTAGE, device_class=SensorDeviceClass.BATTERY),
        ]
    )


class FakeSensor(SensorEntity):
    _attr_should_poll = False
    _attr_has_entity_name = False
    _attr_entity_category = EntityCategory.DIAGNOSTIC
    _attr_device_info = device_info()

    def __init__(
        self,
        key: str,
        value: str | float,
        unit: str | None = None,
        device_class: SensorDeviceClass | None = None,
        options: list[str] | None = None,
    ) -> None:
        self._attr_unique_id = f"{key}_fake_roborock"
        self._attr_name = f"Fake Roborock {key.replace('_', ' ')}"
        # Core gives the battery none: its name comes from the device class.
        self._attr_translation_key = None if device_class is SensorDeviceClass.BATTERY else key
        self._attr_native_value = value
        self._attr_native_unit_of_measurement = unit
        self._attr_device_class = device_class
        self._attr_options = options
