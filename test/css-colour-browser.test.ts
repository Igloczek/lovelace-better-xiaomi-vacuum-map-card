import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Theme colours in any CSS syntax (`hsl()`, named colours, `color-mix()`, ...) are resolved by the
 * browser: `parseCssColor` paints them on a 1 × 1 canvas and reads the pixel back. happy-dom has no
 * canvas, so a stand-in context paints the colours a browser would. The real engines are covered by
 * `test/visual/theme-colours.spec.ts` in Chromium and WebKit.
 */

/** What a browser's canvas does with each colour: its `fillStyle` serialisation and the painted pixel. */
const BROWSER: Record<string, { serialised: string; pixel: [number, number, number, number] }> = {
    "hsl(210 20% 15%)": { serialised: "#1f262e", pixel: [31, 38, 46, 255] },
    rebeccapurple: { serialised: "#663399", pixel: [102, 51, 153, 255] },
    "color-mix(in srgb, red 50%, blue)": { serialised: "color(srgb 0.5 0 0.5)", pixel: [128, 0, 128, 255] },
    "hsl(120 100% 25% / 0.5)": { serialised: "rgba(0, 128, 0, 0.5)", pixel: [0, 128, 0, 128] },
    transparent: { serialised: "rgba(0, 0, 0, 0)", pixel: [0, 0, 0, 0] },
    "#000000": { serialised: "#000000", pixel: [0, 0, 0, 255] },
    "#ffffff": { serialised: "#ffffff", pixel: [255, 255, 255, 255] },
};

function fakeContext() {
    let fill = "#000000";
    const painted = vi.fn();
    const context = {
        get fillStyle() {
            return BROWSER[fill].serialised;
        },
        set fillStyle(value: string) {
            // A browser ignores a value that is not a colour.
            if (value in BROWSER) fill = value;
        },
        clearRect: vi.fn(),
        fillRect: vi.fn(() => painted(fill)),
        getImageData: vi.fn(() => ({ data: Uint8ClampedArray.from(BROWSER[fill].pixel) })),
    };
    return { context, painted };
}

let parse: typeof import("../src/model/room-pill-palette");
let fake: ReturnType<typeof fakeContext>;

beforeEach(async () => {
    // A fresh module per test, so its colour cache starts empty.
    vi.resetModules();
    fake = fakeContext();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
        fake.context as unknown as CanvasRenderingContext2D,
    );
    parse = await import("../src/model/room-pill-palette");
});

afterEach(() => {
    vi.restoreAllMocks();
});

describe("parseCssColor in a browser", () => {
    it("reads hsl(), named colours and color-mix() as the browser paints them", () => {
        expect(parse.parseCssColor("hsl(210 20% 15%)")).toEqual([31, 38, 46]);
        expect(parse.parseCssColor(" RebeccaPurple ")).toEqual([102, 51, 153]);
        expect(parse.parseCssColor("color-mix(in srgb, red 50%, blue)")).toEqual([128, 0, 128]);
    });

    it("drops alpha, and rejects a fully transparent colour and what is not a colour", () => {
        expect(parse.parseCssColor("hsl(120 100% 25% / 0.5)")).toEqual([0, 128, 0]);
        expect(parse.parseCssColor("transparent")).toBeUndefined();
        expect(parse.parseCssColor("var(--x)")).toBeUndefined();
        expect(parse.parseCssColor("not-a-colour")).toBeUndefined();
    });

    it("reads hex and rgb() itself and asks the browser once per colour", () => {
        expect(parse.parseCssColor("#03a9f4")).toEqual([3, 169, 244]);
        expect(parse.parseCssColor("rgb(1 2 3)")).toEqual([1, 2, 3]);
        expect(fake.painted).not.toHaveBeenCalled();
        for (let i = 0; i < 3; i++) expect(parse.parseCssColor("rebeccapurple")).toEqual([102, 51, 153]);
        expect(fake.painted).toHaveBeenCalledTimes(1);
        // A caller changing the returned array does not change the cached colour.
        parse.parseCssColor("rebeccapurple")![0] = 0;
        expect(parse.parseCssColor("rebeccapurple")).toEqual([102, 51, 153]);
    });

    it("gives a dark hsl() theme a dark pill with light text", () => {
        const palette = parse.resolveRoomPillPalette({
            background: "hsl(210 20% 15%)",
            text: "rebeccapurple",
            badge: "color-mix(in srgb, red 50%, blue)",
        });
        expect(palette.background).toEqual([31, 38, 46]);
        // Purple on the dark pill is below 4.5:1, so it is corrected to white, not to the light default.
        expect(palette.text).toEqual([255, 255, 255]);
        expect(palette.badge).toEqual([128, 0, 128]);
    });
});
