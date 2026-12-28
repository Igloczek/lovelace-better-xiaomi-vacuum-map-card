import { describe, expect, it } from "vitest";

import template from "../../src/model/generators/platform_templates/johnnyh1975_roomba_plus.json";
import { PlatformGenerator } from "../../src/model/generators/platform-generator";
import { MapMode } from "../../src/model/map_mode/map-mode";

/**
 * `roomba_plus.clean_room` and `roomba_plus.smart_start` take a list of rooms of any length, so the
 * template sets no limit of its own: a sixth room could not be selected before.
 */
describe("the Roomba+ room modes", () => {
    const modeOf = (config: object) => new MapMode(PlatformGenerator.JOHNNYH1975_ROOMBA_PLUS, config as never, "en");

    it.each(Object.keys(template.map_modes.templates))("%s has no room limit of its own", name => {
        const withoutLimit = modeOf({ selection_type: "ROOM" }).maxSelections;
        expect(modeOf({ template: name }).maxSelections).toBe(withoutLimit);
    });

    it("a limit in the card's own configuration still counts", () => {
        expect(modeOf({ template: "vacuum_clean_segment", max_selections: 3 }).maxSelections).toBe(3);
    });
});
