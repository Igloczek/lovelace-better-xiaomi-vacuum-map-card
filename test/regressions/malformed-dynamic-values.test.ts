import { expect, it, vi } from "vitest";

import { localize } from "../../src/localize/localize";
import { MapMode } from "../../src/model/map_mode/map-mode";
import { getFilledTemplate } from "../../src/templating";
import type { MapModeConfig } from "../../src/types/types";
import {
    fixtureConfig,
    fixtureHass,
    loadSyntheticFixture,
    mountCard,
    settle,
    useHarnessClock,
    withState,
} from "../harness";

const SOURCE = "sensor.saved_places";
const VALUE = "a$$b$&c$'d$`e$1";
const bundle = loadSyntheticFixture();

for (const source of ["attribute", "JSON state"]) {
    it.each([
        {
            type: "PREDEFINED_RECTANGLE",
            key: "zones",
            selector: ".predefined-rectangle",
            valid: ["110", 120, 260, "340", 3],
            other: [1e308, -1.2e308, 1.2e308, -1e308],
        },
        {
            type: "PREDEFINED_POINT",
            key: "position",
            selector: ".predefined-point-icon-wrapper",
            valid: ["110", 120, "2"],
            other: [500, 500],
        },
    ])(
        `$type selects and sends valid entries from a mixed ${source} list`,
        async ({ type, key, selector, valid, other }) => {
            useHarnessClock();
            const short = other.slice(0, -1);
            const invalid = [null, false, " ", "bad", "Infinity", [], {}].map(value => [...short, value]);
            const items = [other, null, "x", short, ...invalid, valid];
            const attribute = source === "attribute";
            const hass = withState(
                fixtureHass(bundle),
                SOURCE,
                attribute ? { state: "ok", attributes: { items } } : { state: JSON.stringify(items) },
            ).hass;
            const entity = attribute ? `${SOURCE}.attributes.items` : SOURCE;
            const mode: MapModeConfig = {
                name: "Saved",
                icon: "mdi:star",
                selection_type: type,
                repeats_type: "NONE",
                service_call_schema: { service: "test.run", service_data: { params: "[[selection]]" } },
                predefined_selections: [key === "zones" ? { zones: entity } : { position: entity }],
            };
            const card = await mountCard(
                { ...fixtureConfig(bundle), tiles: [], icons: [], persist_map_view: false, map_modes: [mode] },
                hass,
            );
            await card.fireMapLoad({ width: 800, height: 600 });
            expect(card.element.generationFailed).toBeFalsy();
            const controls = card.shadowRoot.querySelectorAll(selector);
            expect(controls).toHaveLength(2);
            if (key === "zones") {
                // The synthetic camera maps ten vacuum units to one image pixel.
                const large = controls[0].parentElement!.querySelector(".icon-foreign-object")!;
                for (const axis of ["x", "y"]) {
                    expect(Number.parseFloat(large.getAttribute(axis)!) / 1e307).toBeCloseTo(axis === "x" ? 1.1 : -1.1);
                }
                const icon = controls[1].parentElement!.querySelector(".icon-foreign-object");
                expect(icon?.getAttribute("x")).toBe("18.5px");
                expect(icon?.getAttribute("y")).toBe("23px");
            }
            controls[1].dispatchEvent(new MouseEvent("click", { bubbles: true }));
            await settle(card.element);
            expect(card.shadowRoot.querySelectorAll(`.selected ${selector}`)).toHaveLength(1);
            card.shadowRoot
                .querySelector(".map-actions-item.main")!
                .dispatchEvent(new MouseEvent("click", { bubbles: true }));
            await settle(card.element, 400);
            const calls = vi.mocked(hass.callService).mock.calls.filter(([domain]) => domain === "test");
            expect(calls.map(call => call[2])).toEqual([{ params: key === "zones" ? [valid] : valid }]);
        },
    );
}

it("inserts dollar patterns literally in localized messages", () => {
    expect(localize(["feedback.activation_failed", "{0}", VALUE], "en")).toBe(`Couldn't activate ${VALUE}`);
});

it("inserts dollar patterns literally at every template occurrence", () => {
    expect(getFilledTemplate({ text: "x [[value]] y [[value]]" }, { value: VALUE })).toEqual({
        text: `x ${VALUE} y ${VALUE}`,
    });
});

it("inserts dollar patterns literally in embedded service data", async () => {
    const mode = new MapMode(
        "Xiaomi Miio",
        {
            variables: { value: VALUE },
            service_call_schema: { service: "test.run", service_data: { message: "saved [[value]]!" } },
        },
        "en",
    );
    const call = await mode.getServiceCall(fixtureHass(bundle), fixtureConfig(bundle).entity, [], 1, {});
    expect(call.serviceData).toEqual({ message: `saved ${VALUE}!` });
});
