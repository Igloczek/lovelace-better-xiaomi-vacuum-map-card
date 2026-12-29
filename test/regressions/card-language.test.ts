import { beforeEach, describe, expect, it } from "vitest";

import { setCurrentMode } from "../../src/card/selection";
import { localize } from "../../src/localize/localize";
import { PlatformGenerator } from "../../src/model/generators/platform-generator";
import type { XiaomiVacuumMapCardConfig } from "../../src/types/types";
import {
    fixtureConfig,
    fixtureHass,
    loadSyntheticFixture,
    mountCard,
    settle,
    useHarnessClock,
    type CardHandle,
    type MockHass,
} from "../harness";

// Mount on the harness clock: the mount helpers then advance fake timers instead of sleeping.
beforeEach(() => {
    useHarnessClock();
    // No language stored by the frontend: the card's own resolution is all there is.
    localStorage.removeItem("selectedLanguage");
});

/**
 * One language per card. The card's own texts follow `language`, else the user's Home Assistant
 * language; the generated mode names, tile labels and icon tooltips used to read only `language`
 * and fell back to English, so a Polish user without `language` saw a Polish card with English
 * modes and tiles. The suite only ever ran an English `hass`, where both resolutions agree.
 */

function hassIn(language: string): MockHass {
    return fixtureHass(loadSyntheticFixture(), { language });
}

/** The same `hass` the user had, after switching their Home Assistant language. */
function switchedTo(hass: MockHass, language: string): MockHass {
    return { ...hass, language, locale: { ...hass.locale, language } };
}

function config(extra: Partial<XiaomiVacuumMapCardConfig> = {}): XiaomiVacuumMapCardConfig {
    return { ...fixtureConfig(loadSyntheticFixture()), ...extra };
}

/** Every generated text of the card: mode names in the menu, tile labels and icon tooltips. */
function generatedTexts(handle: CardHandle) {
    const root = handle.shadowRoot;
    return {
        modes: [...root.querySelectorAll(".map-controls .dropdown-menu-entry-text")].map(e => e.textContent?.trim()),
        currentMode: root.querySelector(".map-controls .dropdown-menu-button-text")?.textContent?.trim(),
        tiles: [...root.querySelectorAll(".tile-title")].map(e => e.textContent?.trim()),
        icons: (handle.element.currentPreset!.icons ?? []).map(i => i.tooltip),
    };
}

/** What the generated texts read in `language`, built from the platform's own templates. */
function expectWrittenIn(handle: CardHandle, language: string): void {
    const platform = PlatformGenerator.getPlatformName(handle.element.currentPreset!.vacuum_platform);
    const modeNames = handle.element.modes.map(mode => {
        const template = PlatformGenerator.getModeTemplate(platform, mode.config.template ?? "");
        return localize(template.name ?? "", language);
    });
    const texts = generatedTexts(handle);
    expect(handle.element.modes.map(m => m.name)).toEqual(modeNames);
    expect(texts.modes.length).toBeGreaterThan(1);
    expect(texts.modes).toEqual(modeNames);
    expect(texts.currentMode).toBe(modeNames[handle.element.selectedMode]);
    expect(texts.tiles).toContain(localize("tile.battery_level.label", language));
    expect(texts.tiles).toContain(localize("tile.fan_speed.label", language));
    expect(texts.icons).toContain(localize("icon.vacuum_locate", language));
    // The card's own text in the same language.
    expect(handle.element._localize("common.version")).toBe(localize("common.version", language));
}

describe("generated texts use the card's language", () => {
    it("follows the user's Home Assistant language when the card sets none", async () => {
        const handle = await mountCard(config(), hassIn("pl"));
        await settle(handle.element);

        expectWrittenIn(handle, "pl");
        expect(generatedTexts(handle).tiles).not.toContain("Battery");
    });

    it("uses the configured language over the user's", async () => {
        const handle = await mountCard(config({ language: "de" }), hassIn("pl"));
        await settle(handle.element);

        expectWrittenIn(handle, "de");
    });

    it("follows a language switch at runtime and keeps the selected mode", async () => {
        const handle = await mountCard(config(), hassIn("en"));
        await settle(handle.element);
        expectWrittenIn(handle, "en");
        setCurrentMode(handle.element, 1);
        await settle(handle.element);

        await handle.updateHass(switchedTo(handle.hass, "pl"));
        await settle(handle.element);

        expectWrittenIn(handle, "pl");
        expect(handle.element.selectedMode).toBe(1);
    });

    it("keeps the configured language when the user's language changes", async () => {
        const handle = await mountCard(config({ language: "de" }), hassIn("en"));
        await settle(handle.element);

        await handle.updateHass(switchedTo(handle.hass, "pl"));
        await settle(handle.element);

        expectWrittenIn(handle, "de");
    });
});

describe("Home Assistant locale codes", () => {
    it.each([
        ["nb", "Sonerengjøring", "Batteri", "Lokaliser"],
        ["zh-Hans", "划区清扫", "剩余电量", "定位"],
        ["es-419", "Limpiar zona", "Batería", "Localizar"],
        ["zh-Hant", "劃區清掃", "剩餘電量", "定位"],
        ["pt-BR", "Limpar zona", "Bateria", "Localizar"],
        ["xx", "Zone cleanup", "Battery", "Locate"],
    ])("renders %s without a card override", async (language, zone, battery, locate) => {
        const handle = await mountCard(config(), hassIn(language));
        await settle(handle.element);

        const texts = generatedTexts(handle);
        expect(texts.modes).toContain(zone);
        expect(texts.tiles).toContain(battery);
        expect(texts.icons).toContain(locate);
    });

    it("keeps an explicit alias when Home Assistant changes language", async () => {
        const handle = await mountCard(config({ language: "nb" }), hassIn("zh-Hans"));
        await settle(handle.element);
        expect(generatedTexts(handle).tiles).toContain("Batteri");

        await handle.updateHass(switchedTo(handle.hass, "es-419"));
        await settle(handle.element);
        expect(generatedTexts(handle).tiles).toContain("Batteri");
    });
});
