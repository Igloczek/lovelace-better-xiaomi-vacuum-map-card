import type { Page } from "@playwright/test";

import { CARD_SELECTOR, card, expect, openDashboard, test, waitForCard, waitForMapImage } from "./helpers";

/**
 * The card's menus and map controls with a keyboard in the real Home Assistant frontend, in
 * Chromium and WebKit. The mode and icon menus are Home Assistant's own `ha-dropdown`, which the
 * Vitest and visual harnesses only stub: Enter, Space or the down arrow on the menu's button must
 * open it as a tap does and put the focus on the current entry, the arrows move between the
 * entries, Enter or Space chooses one and gives the focus back to the button, and Escape closes it.
 * Before this the menus could not be reached or opened without a pointer.
 */

const TRIGGER = `${CARD_SELECTOR} .map-controls .dropdown-menu-button`;
const ENTRIES = `${CARD_SELECTOR} .map-controls .dropdown-list-item`;

/** The `aria-label` of the element with the focus inside the card, or null. */
function focused(page: Page): Promise<string | null> {
    return page.evaluate(() => {
        // The card sits deep in Home Assistant's shadow roots: follow the focus down into it.
        let active: Element | null = document.activeElement;
        while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
        return active?.getAttribute("aria-label") ?? null;
    });
}

async function menuOpen(page: Page): Promise<boolean> {
    return page.locator(ENTRIES).first().isVisible();
}

test("the mode menu opens, moves and chooses with the keyboard", async ({ loggedIn: page }) => {
    await openDashboard(page, "/e2e-map/map");
    await waitForCard(page);
    await waitForMapImage(await card(page));

    const trigger = page.locator(TRIGGER);
    await expect(trigger).toHaveAttribute("role", "button");
    await expect(trigger).toHaveAttribute("aria-label", "Mode: Rooms");
    await trigger.focus();
    expect(await menuOpen(page)).toBe(false);

    await page.keyboard.press("Enter");
    await expect.poll(() => menuOpen(page)).toBe(true);
    // Home Assistant's dropdown says what the button opens.
    await expect(trigger).toHaveAttribute("aria-haspopup", "menu");
    await expect.poll(() => focused(page)).toBe("Rooms");

    await page.keyboard.press("ArrowDown");
    await expect.poll(() => focused(page)).toBe("Zone cleanup");
    await page.keyboard.press("Enter");
    await expect.poll(() => menuOpen(page)).toBe(false);
    await expect(trigger).toHaveAttribute("aria-label", "Mode: Zone cleanup");
    await expect.poll(() => focused(page)).toBe("Mode: Zone cleanup");

    // Space opens it too, and Escape closes it with the focus back on the button.
    await page.keyboard.press(" ");
    await expect.poll(() => menuOpen(page)).toBe(true);
    await expect.poll(() => focused(page)).toBe("Zone cleanup");
    await page.keyboard.press("Escape");
    await expect.poll(() => menuOpen(page)).toBe(false);
    await expect.poll(() => focused(page)).toBe("Mode: Zone cleanup");
    await expect(trigger).toHaveAttribute("aria-label", "Mode: Zone cleanup");

    // Back to the rooms with the up arrow, which wraps from the first entry to the last.
    await page.keyboard.press("ArrowDown");
    await expect.poll(() => focused(page)).toBe("Zone cleanup");
    await page.keyboard.press("ArrowUp");
    await expect.poll(() => focused(page)).toBe("Rooms");
    await page.keyboard.press(" ");
    await expect.poll(() => menuOpen(page)).toBe(false);
    await expect(trigger).toHaveAttribute("aria-label", "Mode: Rooms");
});

test("a tap still opens the menu without moving the focus into it", async ({ loggedIn: page }) => {
    await openDashboard(page, "/e2e-map/map");
    await waitForCard(page);
    await page.locator(TRIGGER).click();
    await expect.poll(() => menuOpen(page)).toBe(true);
    expect(await focused(page)).not.toBe("Rooms");
    await page.locator(ENTRIES).nth(1).click();
    await expect.poll(() => menuOpen(page)).toBe(false);
    await expect(page.locator(TRIGGER)).toHaveAttribute("aria-label", "Mode: Zone cleanup");
    await page.locator(TRIGGER).click();
    await page.locator(ENTRIES).first().click();
    await expect(page.locator(TRIGGER)).toHaveAttribute("aria-label", "Mode: Rooms");
});

test("Enter locks the map with Home Assistant's icon as the button", async ({ loggedIn: page }) => {
    await openDashboard(page, "/e2e-map/map");
    await waitForCard(page);
    const lock = page.locator(`${CARD_SELECTOR} .map-overlay-top-right > ha-icon`);
    await expect(lock).toHaveAttribute("aria-label", "Lock map");
    await lock.focus();
    await page.keyboard.press("Enter");
    await expect(lock).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(`${CARD_SELECTOR} .map-zoom-icons`)).toHaveCSS("visibility", "hidden");
    await page.keyboard.press(" ");
    await expect(lock).toHaveAttribute("aria-pressed", "false");
});
