import type { HomeAssistantFixed } from "../types/fixes";
import type { XiaomiVacuumMapCard } from "../xiaomi-vacuum-map-card";
import { cardLanguage } from "../localize/localize";
import { refreshGeneratedIconsAndTiles } from "./registry";

/**
 * True when a `hass` update changes the language the card writes in: the user switched Home
 * Assistant's language and the card has no `language` of its own.
 */
export function cardLanguageChanged(card: XiaomiVacuumMapCard, oldHass: HomeAssistantFixed | undefined): boolean {
    if (!card.config || !oldHass || !card.hass || oldHass === card.hass) return false;
    return cardLanguage(oldHass, card.config) !== cardLanguage(card.hass, card.config);
}

/**
 * Brings the generated texts to the card's current language: the mode names at once, and the
 * generated tile labels and icon tooltips by generating them again. The modes, the selection and
 * the map view stay as they are.
 */
export function followCardLanguage(card: XiaomiVacuumMapCard): void {
    const language = cardLanguage(card.hass, card.config);
    card.modes.forEach(mode => mode.setLanguage(language));
    // A new list, so the mode menu renders the new names; the mode objects are the same.
    card.modes = [...card.modes];
    refreshGeneratedIconsAndTiles(card);
}
