import type { Page } from "@playwright/test";

import {
    card,
    clickRoom,
    expect,
    getDashboardConfig,
    openDashboard,
    saveDashboardConfig,
    test,
    waitForCard,
    waitForMapImage,
} from "./helpers";

/**
 * The public selection event through what only a real dashboard does to the card element: Home
 * Assistant builds a new card after another page, a dashboard save or the end of editing.
 * A `window` listener must always end with the rooms the map shows.
 */
const EVENT = "better-xiaomi-vacuum-map-card-selection";

async function record(page: Page): Promise<void> {
    await page.evaluate(name => {
        const events: unknown[][] = [];
        (window as any).__selections = events;
        window.addEventListener(name, event => events.push((event as CustomEvent).detail.selection));
    }, EVENT);
}

/** The selections announced since the last call. */
function heard(page: Page): Promise<unknown[][]> {
    return page.evaluate(() => (window as any).__selections.splice(0));
}

async function navigateInApp(page: Page, path: string): Promise<void> {
    await page.evaluate(target => {
        history.pushState(null, "", target);
        window.dispatchEvent(new CustomEvent("location-changed", { detail: { replace: false } }));
    }, path);
    await page.waitForURL(`**${path}`);
}

async function selectRoom(page: Page): Promise<void> {
    await waitForCard(page);
    const target = await card(page);
    await waitForMapImage(target);
    await heard(page);
    await clickRoom(page, target, "2");
    await expect.poll(async () => (await heard(page)).at(-1)?.map(String)).toEqual(["2"]);
}

function shownSelection(page: Page): Promise<string[]> {
    return card(page).then(target =>
        target.evaluate(element => element.selectedRooms.map((room: any) => String(room.toVacuum()))),
    );
}

async function expectAnnouncedState(page: Page): Promise<string[]> {
    let last: unknown[] | undefined;
    await expect
        .poll(async () => (last = (await heard(page)).at(-1) ?? last) !== undefined, { timeout: 20_000 })
        .toBe(true);
    await waitForCard(page);
    const shown = await shownSelection(page);
    expect(last!.map(String)).toEqual(shown);
    return shown;
}

test("a listener follows the card through another page and a dashboard save", async ({ loggedIn: page }) => {
    await openDashboard(page, "/e2e-selection/rooms");
    await record(page);

    await selectRoom(page);
    await navigateInApp(page, "/history");
    await expect(page.locator("better-xiaomi-vacuum-map-card")).toHaveCount(0);
    expect(await heard(page)).toEqual([]);
    await navigateInApp(page, "/e2e-selection/rooms");
    expect(await expectAnnouncedState(page)).toEqual([]);

    await selectRoom(page);
    const config = await getDashboardConfig("e2e-selection");
    await saveDashboardConfig("e2e-selection", config);
    expect(await expectAnnouncedState(page)).toEqual([]);
});

test("a card created in edit mode announces itself once editing ends", async ({ loggedIn: page }) => {
    await openDashboard(page, "/e2e-selection/rooms?edit=1");
    await record(page);
    await waitForCard(page);
    await page.getByRole("button", { name: "Done", exact: true }).click();
    expect(await expectAnnouncedState(page)).toEqual([]);
});
