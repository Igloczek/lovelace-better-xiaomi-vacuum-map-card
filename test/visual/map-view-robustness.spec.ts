import { expect, test, type Page } from "@playwright/test";

import { settled } from "./support";

import {
    CARD,
    cardConfig,
    cardState,
    expectCentre,
    livingRoomAlignmentError,
    mount,
    nextLayout,
    setContainerWidth,
    setZoom,
    storedEntryCount,
    viewCentre,
    type VisualWindow,
} from "./map-view-helpers";

/**
 * Map view robustness in a real browser layout: the scenarios that failed for users rather than in
 * idealised unit tests. They change the card width, reload or resize the camera image, detach and
 * re-attach the card, then assert geometry — which map point is in the middle of the viewport, and
 * whether the room overlay still covers its room in the image. Touch gestures are in
 * `touch-gestures.spec.ts`, which runs in WebKit too.
 *
 * Screenshot-free on purpose, so the file runs on any host as well as in the pinned CI image.
 */

const pageErrors = new WeakMap<Page, string[]>();

test.beforeEach(async ({ page }) => {
    const errors: string[] = [];
    pageErrors.set(page, errors);
    page.on("pageerror", error => errors.push(`pageerror: ${error.message}`));
    page.on("console", message => {
        if (message.type() === "error") errors.push(`console.error: ${message.text()}`);
    });
    await page.goto("/");
    await page.waitForFunction(() => (window as unknown as VisualWindow).visualHarness?.ready === true, undefined, {
        timeout: 15_000,
    });
});

test.afterEach(async ({ page }) => {
    expect(pageErrors.get(page) ?? []).toEqual([]);
});

/** Replaces the camera state the way a new camera snapshot does, optionally with new attributes. */
async function updateCamera(page: Page, token: string, attributes: Record<string, unknown> = {}): Promise<void> {
    await page.evaluate(
        input => {
            const harness = (window as unknown as VisualWindow).visualHarness;
            const camera = harness.hass.states["camera.vacuum_map"];
            const nextCamera = {
                ...camera,
                last_updated: new Date().toISOString(),
                attributes: {
                    ...(camera.attributes as Record<string, unknown>),
                    entity_picture: `/api/camera_proxy/camera.vacuum_map?token=${input.token}`,
                    ...input.attributes,
                },
            };
            harness.hass = { ...harness.hass, states: { ...harness.hass.states, "camera.vacuum_map": nextCamera } };
            (document.querySelector("better-xiaomi-vacuum-map-card") as unknown as { hass: unknown }).hass =
                harness.hass;
        },
        { token, attributes },
    );
}

async function waitForImageLoad(page: Page, token: string): Promise<void> {
    await page.waitForFunction(expected => {
        const card = document.querySelector("better-xiaomi-vacuum-map-card") as HTMLElement | null;
        const image = card?.shadowRoot?.getElementById("map-image-source") as HTMLImageElement | null;
        return !!image && image.src.includes(`token=${expected}`) && image.complete && image.naturalWidth > 0;
    }, token);
    await settled(page);
    await nextLayout(page);
}

test.describe("persisted map view across card widths", () => {
    // A stored view is in the browser's localStorage, so the same view is reopened at whatever
    // width the card has now: a rotated phone, a resized window, a sections column change.
    for (const rotation of [0, 90] as const) {
        test(`a view stored at 800 px reopens on the same map point at 400 px (rotation ${rotation})`, async ({
            page,
        }) => {
            const config = cardConfig({ map_rotation: rotation });
            await setContainerWidth(page, 800);
            await mount(page, config);
            await setZoom(page, 2.5, { x: 0.3, y: 0.6 });
            const saved = await viewCentre(page);
            expectCentre(saved, { x: 0.3, y: 0.6 }, "zoomed at 800 px");
            await expect.poll(() => storedEntryCount(page)).toBeGreaterThan(0);

            await setContainerWidth(page, 400);
            await mount(page, config);
            expect((await cardState(page)).mapScale).toBeCloseTo(2.5, 5);
            expectCentre(await viewCentre(page), saved, "reopened at 400 px");
        });
    }

    test("resizing the card while zoomed keeps the same map point in view", async ({ page }) => {
        await setContainerWidth(page, 800);
        await mount(page, cardConfig({ map_rotation: 90 }));
        await setZoom(page, 2.5, { x: 0.7, y: 0.35 });
        const before = await viewCentre(page);

        await setContainerWidth(page, 400);
        await nextLayout(page);
        await expect.poll(async () => Math.abs((await viewCentre(page)).x - before.x)).toBeLessThanOrEqual(0.01);
        expectCentre(await viewCentre(page), before, "after shrinking to 400 px");
        await expect.poll(() => livingRoomAlignmentError(page)).toBeLessThanOrEqual(1.5);

        await setContainerWidth(page, 1000);
        await nextLayout(page);
        await expect.poll(async () => Math.abs((await viewCentre(page)).x - before.x)).toBeLessThanOrEqual(0.01);
        expectCentre(await viewCentre(page), before, "after growing to 1000 px");

        // The rescaled view is what is stored, so a reload at the new width still frames it.
        await expect.poll(() => storedEntryCount(page)).toBeGreaterThan(0);
        await mount(page, cardConfig({ map_rotation: 90 }));
        expectCentre(await viewCentre(page), before, "reopened at 1000 px");
    });
});

test.describe("camera image reloads", () => {
    test("a new snapshot while zoomed and rotated keeps the view and the overlay aligned", async ({ page }) => {
        await setContainerWidth(page, 400);
        await mount(page, cardConfig({ map_rotation: 90 }));
        await setZoom(page, 2.5, { x: 0.65, y: 0.3 });
        const before = await viewCentre(page);
        const { realScale } = await cardState(page);
        expect(await livingRoomAlignmentError(page)).toBeLessThanOrEqual(1.5);

        for (const token of ["one", "two", "three"]) {
            await updateCamera(page, token);
            await waitForImageLoad(page, token);
        }

        const after = await cardState(page);
        expect(after.mapScale).toBeCloseTo(2.5, 5);
        expect(after.mapRotation).toBe(90);
        // A transformed measurement would fold the zoom into the base scale on every load.
        expect(after.realScale).toBeCloseTo(realScale, 5);
        expectCentre(await viewCentre(page), before, "after three reloads");
        expect(await livingRoomAlignmentError(page)).toBeLessThanOrEqual(1.5);
    });

    test("a camera image that changes size mid-session keeps the overlay on its room", async ({ page }) => {
        // Serve a 2x copy of the fixture for the "big" snapshot, with calibration doubled to match,
        // as a camera does when it renders the map at a new resolution.
        await page.route("**/api/camera_proxy/**", async route => {
            if (!route.request().url().includes("token=big")) return route.continue();
            const body = await page.evaluate(async () => {
                const source = new Image();
                source.src = "/fixtures/synthetic/map.png";
                await source.decode();
                const canvas = document.createElement("canvas");
                canvas.width = source.naturalWidth * 2;
                canvas.height = source.naturalHeight * 2;
                const context = canvas.getContext("2d") as CanvasRenderingContext2D;
                context.imageSmoothingEnabled = false;
                context.drawImage(source, 0, 0, canvas.width, canvas.height);
                return canvas.toDataURL("image/png").split(",")[1];
            });
            await route.fulfill({ status: 200, contentType: "image/png", body: Buffer.from(body, "base64") });
        });
        await setContainerWidth(page, 400);
        await mount(page, cardConfig());
        await setZoom(page, 2, { x: 0.6, y: 0.3 });
        const before = await viewCentre(page);
        const small = await cardState(page);

        await updateCamera(page, "big", {
            calibration_points: [
                { map: { x: 0, y: 0 }, vacuum: { x: 0, y: 0 } },
                { map: { x: 400, y: 0 }, vacuum: { x: 2000, y: 0 } },
                { map: { x: 0, y: 300 }, vacuum: { x: 0, y: 1500 } },
            ],
        });
        await waitForImageLoad(page, "big");

        const big = await cardState(page);
        expect(big.realScale).toBeCloseTo(small.realScale / 2, 5);
        expectCentre(await viewCentre(page), before, "after the image doubled");
        await expect.poll(() => livingRoomAlignmentError(page)).toBeLessThanOrEqual(1.5);
    });
});

test.describe("re-attach", () => {
    test("a card detached and re-attached during its delayed work keeps its view and overlay", async ({ page }) => {
        await setContainerWidth(page, 400);
        await mount(page, cardConfig({ map_rotation: 90 }));
        await setZoom(page, 2, { x: 0.4, y: 0.4 });
        const before = await viewCentre(page);

        // What a Lovelace re-layout does: remove the element and add it back, here inside the
        // 100 ms window of the delayed restore and while a camera snapshot is loading.
        await updateCamera(page, "reattach");
        await page.evaluate(() => {
            const card = document.querySelector("better-xiaomi-vacuum-map-card") as HTMLElement;
            const root = document.getElementById("card-root") as HTMLElement;
            card.remove();
            // Time is the scenario here: the card comes back 30 ms later, inside its delayed work.
            setTimeout(() => root.appendChild(card), 30);
        });
        await page.waitForFunction(() => document.querySelector("better-xiaomi-vacuum-map-card")?.isConnected);
        await waitForImageLoad(page, "reattach");
        await settled(page);

        expectCentre(await viewCentre(page), before, "after re-attach");
        expect((await cardState(page)).mapScale).toBeCloseTo(2, 5);
        expect(await livingRoomAlignmentError(page)).toBeLessThanOrEqual(1.5);
        const transition = await page.evaluate(() => {
            const card = document.querySelector("better-xiaomi-vacuum-map-card") as HTMLElement;
            const content = card.shadowRoot?.getElementById("map-zoomer-content") as HTMLElement;
            return getComputedStyle(content).transitionDuration;
        });
        expect(transition).toBe("0s");
    });
});

test.describe("map appearance", () => {
    test("transparent_background clears the white map background in a dark theme and keeps rooms detected", async ({
        page,
    }) => {
        await page.emulateMedia({ colorScheme: "dark" });
        await page.evaluate(() => {
            const style = document.documentElement.style;
            style.setProperty("--card-background-color", "#1c1c1c");
            style.setProperty("--primary-text-color", "#e1e1e1");
            document.body.style.background = "#111111";
        });
        await setContainerWidth(page, 400);
        await mount(page, cardConfig({ map_source: { camera: "camera.vacuum_map", transparent_background: true } }));

        const pixels = await page.evaluate(() => {
            const card = document.querySelector("better-xiaomi-vacuum-map-card") as HTMLElement;
            const canvas = card.shadowRoot?.getElementById("map-image") as HTMLCanvasElement;
            const context = canvas.getContext("2d") as CanvasRenderingContext2D;
            const at = (x: number, y: number) => Array.from(context.getImageData(x, y, 1, 1).data);
            return { background: at(5, 5), room: at(130, 40) };
        });
        expect(pixels.background[3], "the white background is transparent").toBe(0);
        expect(pixels.room).toEqual([60, 180, 75, 255]);

        // Room detection still finds the rooms on the processed canvas, aligned with the image.
        await expect.poll(() => livingRoomAlignmentError(page)).toBeLessThanOrEqual(1.5);

        // Labels stay readable on any room colour: the pill draws its own opaque body behind the
        // name, in the dark theme's colours, with the name at 4.5:1 or better against it.
        const label = await page.evaluate(() => {
            const card = document.querySelector("better-xiaomi-vacuum-map-card") as HTMLElement;
            const pill = card.shadowRoot?.querySelector(".room-1-wrapper .room-pill");
            const style = getComputedStyle(pill as Element);
            return { colour: style.color, background: style.backgroundColor };
        });
        const luminance = (colour: string): number => {
            const [r, g, b] = (colour.match(/\d+(\.\d+)?/g) ?? ["0", "0", "0"])
                .slice(0, 3)
                .map(Number)
                .map(v => v / 255)
                .map(v => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
            return 0.2126 * r + 0.7152 * g + 0.0722 * b;
        };
        const [light, dark] = [luminance(label.colour), luminance(label.background)].sort((a, b) => b - a);
        expect((light + 0.05) / (dark + 0.05)).toBeGreaterThanOrEqual(4.5);
    });
});

test.describe("horizontal layout at phone widths", () => {
    // Below the breakpoint the map takes the whole card and the controls follow it: on a phone the
    // side-by-side arrangement left the map 122 px wide at 320 px.
    for (const width of [320, 360, 390] as const) {
        test(`stacks inside a ${width} px card and keeps the map usable`, async ({ page }) => {
            await page.setViewportSize({ width, height: 800 });
            await page.evaluate(cardWidth => {
                const root = document.getElementById("card-root");
                if (root) root.style.width = `${cardWidth}px`;
            }, width);
            await mount(
                page,
                cardConfig({
                    layout: "horizontal",
                    map_modes: [
                        { template: "vacuum_clean_segment" },
                        { template: "vacuum_clean_zone" },
                        { template: "vacuum_goto" },
                    ],
                }),
            );
            const metrics = await page.evaluate(() => {
                const card = document.querySelector("better-xiaomi-vacuum-map-card") as HTMLElement;
                const root = card.shadowRoot as ShadowRoot;
                const haCard = root.querySelector("ha-card") as HTMLElement;
                const map = (root.getElementById("map-zoomer") as HTMLElement).getBoundingClientRect();
                const controls = (root.querySelector(".controls-wrapper") as HTMLElement).getBoundingClientRect();
                return {
                    pageScroll: document.documentElement.scrollWidth,
                    cardScroll: haCard.scrollWidth,
                    cardWidth: haCard.clientWidth,
                    map: { top: map.top, bottom: map.bottom, x: map.x, width: map.width, right: map.right },
                    controls: { top: controls.top, x: controls.x, right: controls.right, width: controls.width },
                };
            });
            expect(metrics.pageScroll, "no horizontal page scroll").toBeLessThanOrEqual(width);
            expect(metrics.cardScroll, "nothing overflows the card sideways").toBeLessThanOrEqual(
                metrics.cardWidth + 1,
            );
            expect(metrics.controls.right).toBeLessThanOrEqual(width + 0.5);
            // Stacked: the map spans the card and the controls start below it.
            expect(metrics.map.width, "the map takes the card width").toBeGreaterThanOrEqual(width - 32);
            expect(metrics.controls.top, "the controls follow the map").toBeGreaterThanOrEqual(metrics.map.bottom - 1);
            await expect.poll(() => livingRoomAlignmentError(page)).toBeLessThanOrEqual(1.5);
        });
    }

    // 412 px is above the breakpoint: the wide phone keeps the side-by-side arrangement.
    test("stays side by side inside a 412 px card", async ({ page }) => {
        const width = 412;
        await page.setViewportSize({ width, height: 800 });
        await page.evaluate(cardWidth => {
            const root = document.getElementById("card-root");
            if (root) root.style.width = `${cardWidth}px`;
        }, width);
        await mount(
            page,
            cardConfig({
                layout: "horizontal",
                map_modes: [
                    { template: "vacuum_clean_segment" },
                    { template: "vacuum_clean_zone" },
                    { template: "vacuum_goto" },
                ],
            }),
        );
        const metrics = await page.evaluate(() => {
            const card = document.querySelector("better-xiaomi-vacuum-map-card") as HTMLElement;
            const root = card.shadowRoot as ShadowRoot;
            const haCard = root.querySelector("ha-card") as HTMLElement;
            const map = (root.getElementById("map-zoomer") as HTMLElement).getBoundingClientRect();
            const controls = (root.querySelector(".controls-column") as HTMLElement).getBoundingClientRect();
            return {
                pageScroll: document.documentElement.scrollWidth,
                cardScroll: haCard.scrollWidth,
                cardWidth: haCard.clientWidth,
                map: { x: map.x, width: map.width, right: map.right },
                controls: { x: controls.x, right: controls.right },
            };
        });
        expect(metrics.pageScroll, "no horizontal page scroll").toBeLessThanOrEqual(width);
        expect(metrics.cardScroll, "nothing overflows the card sideways").toBeLessThanOrEqual(metrics.cardWidth + 1);
        expect(metrics.controls.right).toBeLessThanOrEqual(width + 0.5);
        expect(metrics.map.right).toBeLessThanOrEqual(metrics.controls.x + 0.5);
        // The map keeps at least 40 % of the card; the controls column is clamped.
        expect(metrics.map.width).toBeGreaterThanOrEqual(width * 0.4);
        await expect.poll(() => livingRoomAlignmentError(page)).toBeLessThanOrEqual(1.5);
    });
});

test.describe("horizontal layout in a parent that sizes the card from its content", () => {
    /*
     * The horizontal card is a container (`container-type: inline-size` on `ha-card`), and inline
     * size containment means a parent cannot size the card from its contents: the card's intrinsic
     * width becomes 0. Masonry, the sections view and a stack give the card a width, so they are
     * unaffected, but an `inline-block` parent, a flex row's `flex: 0 1 auto` child, a
     * `width: fit-content` wrapper and card-mod centring all ask the card how wide it wants to be.
     * `contain-intrinsic-inline-size` answers that question; these three parents prove it in a real
     * browser, with the card's own layout (not just a non-zero width) checked afterwards.
     */
    const PARENTS = [
        { name: "an inline-block parent", parent: { display: "inline-block" } },
        { name: "a flex row that centres the card", parent: { display: "flex", justifyContent: "center" } },
        { name: "a fit-content wrapper", parent: { width: "fit-content" } },
    ] as const;

    for (const { name, parent } of PARENTS) {
        test(`keeps a real width and its two columns inside ${name}`, async ({ page }) => {
            await page.setViewportSize({ width: 1000, height: 900 });
            await page.evaluate(parentCss => {
                const root = document.getElementById("card-root") as HTMLElement;
                root.removeAttribute("style");
                Object.assign(root.style, parentCss);
            }, parent);
            await mount(
                page,
                cardConfig({
                    layout: "horizontal",
                    map_modes: [
                        { template: "vacuum_clean_segment" },
                        { template: "vacuum_clean_zone" },
                        { template: "vacuum_goto" },
                    ],
                }),
            );
            // The card is a flex item / inline-level box in these parents; the width has to come
            // from the card itself, which is exactly the case containment broke. Home Assistant
            // renders the element as a block, so pin that and leave the parent to size it.
            await page.evaluate(() => {
                const card = document.querySelector("better-xiaomi-vacuum-map-card") as HTMLElement;
                card.style.display = "block";
            });
            await nextLayout(page);

            const metrics = await page.evaluate(() => {
                const card = document.querySelector("better-xiaomi-vacuum-map-card") as HTMLElement;
                const root = card.shadowRoot as ShadowRoot;
                const haCard = root.querySelector("ha-card") as HTMLElement;
                const map = (root.getElementById("map-zoomer") as HTMLElement).getBoundingClientRect();
                const column = (root.querySelector(".controls-column") as HTMLElement).getBoundingClientRect();
                const cardBox = card.getBoundingClientRect();
                const cardStyle = getComputedStyle(haCard);
                return {
                    card: { left: cardBox.left, width: cardBox.width },
                    haCard: { width: haCard.getBoundingClientRect().width, scrollWidth: haCard.scrollWidth },
                    intrinsic: cardStyle.containIntrinsicInlineSize,
                    map: { x: map.x, width: map.width, right: map.right },
                    column: { x: column.x, width: column.width },
                };
            });

            // 0 px was the bug: the containment left the card with no intrinsic width at all.
            expect(metrics.haCard.width, "the card must keep a real width").toBeGreaterThan(300);
            expect(metrics.card.width, "the card element's box follows it").toBeGreaterThan(300);
            // 500 px is the intrinsic width, so above the 400 px breakpoint: still two columns.
            expect(metrics.map.width, "the map keeps its column").toBeGreaterThan(200);
            expect(metrics.map.right, "the controls sit beside the map, not under it").toBeLessThanOrEqual(
                metrics.column.x + 0.5,
            );
            expect(metrics.column.width, "the controls keep their clamped column").toBeGreaterThan(150);
            expect(metrics.haCard.scrollWidth, "nothing overflows the card sideways").toBeLessThanOrEqual(
                metrics.haCard.width + 1,
            );
            expect(metrics.intrinsic, "the escape hatch for the containment").toMatch(/^500px/);
            await expect.poll(() => livingRoomAlignmentError(page)).toBeLessThanOrEqual(1.5);
        });
    }
});

test.describe("cards mounted while hidden", () => {
    test("a card mounted inside a hidden container applies its stored view and scale when shown", async ({ page }) => {
        const config = cardConfig({ map_rotation: 90 });
        await setContainerWidth(page, 400);
        await mount(page, config);
        await setZoom(page, 2.5, { x: 0.3, y: 0.6 });
        const saved = await viewCentre(page);
        await expect.poll(() => storedEntryCount(page)).toBeGreaterThan(0);
        await settled(page);

        // A popup, a tab card or a closed conditional container: the card is created, gets its
        // config and hass and loads its map while the container is display: none.
        await page.evaluate(() => {
            const root = document.getElementById("card-root") as HTMLElement;
            root.style.display = "none";
        });
        await page.evaluate(input => {
            const harness = (window as unknown as VisualWindow).visualHarness;
            const root = document.getElementById("card-root") as HTMLElement;
            root.replaceChildren();
            const card = document.createElement("better-xiaomi-vacuum-map-card") as HTMLElement & {
                setConfig: (config: unknown) => void;
                hass: unknown;
            };
            card.setConfig(input);
            card.hass = harness.hass;
            root.appendChild(card);
        }, config);
        await page.waitForFunction(() => {
            const card = document.querySelector("better-xiaomi-vacuum-map-card") as HTMLElement | null;
            const image = card?.shadowRoot?.getElementById("map-image-source") as HTMLImageElement | null;
            return !!image && image.complete && image.naturalWidth > 0;
        });
        await settled(page);

        // Shown again with nothing else happening: no hass update, no camera change.
        await page.evaluate(() => {
            (document.getElementById("card-root") as HTMLElement).style.display = "";
        });
        await expect.poll(async () => (await cardState(page)).mapScale, { timeout: 3000 }).toBeCloseTo(2.5, 5);
        expect((await cardState(page)).mapRotation).toBe(90);
        expectCentre(await viewCentre(page), saved, "shown after a hidden mount");
        await expect.poll(() => livingRoomAlignmentError(page)).toBeLessThanOrEqual(1.5);
    });
});

test.describe("map lock persistence", () => {
    function locked(page: Page): Promise<boolean> {
        return page.evaluate(
            () =>
                (document.querySelector("better-xiaomi-vacuum-map-card") as unknown as { mapLocked: boolean })
                    .mapLocked,
        );
    }

    test("the lock state and the locked view are remembered across a reload", async ({ page }) => {
        await setContainerWidth(page, 400);
        await mount(page, cardConfig());
        await setZoom(page, 2, { x: 0.6, y: 0.4 });
        const view = await viewCentre(page);
        await page.locator(`${CARD} ha-icon[icon="mdi:lock-open"]`).click();
        expect(await locked(page)).toBe(true);
        await settled(page);

        await mount(page, cardConfig());
        expect(await locked(page)).toBe(true);
        expectCentre(await viewCentre(page), view, "locked view after reload");
        await expect(page.locator(`${CARD} .map-zoom-icons`)).toBeHidden();
    });

    test("persist_map_lock: false keeps the view but not the lock", async ({ page }) => {
        await setContainerWidth(page, 400);
        await mount(page, cardConfig({ persist_map_lock: false }));
        await setZoom(page, 2, { x: 0.6, y: 0.4 });
        await page.locator(`${CARD} ha-icon[icon="mdi:lock-open"]`).click();
        await settled(page);

        await mount(page, cardConfig({ persist_map_lock: false }));
        expect(await locked(page)).toBe(false);
        expect((await cardState(page)).mapScale).toBeCloseTo(2, 5);
    });
});
