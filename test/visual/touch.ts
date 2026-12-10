import type { Page } from "@playwright/test";

/**
 * Touch input for the visual suite, in Chromium and WebKit.
 *
 * What is real and what is simulated:
 *
 * - **A tap** is `page.touchscreen.tap()` in both engines: the browser's own input pipeline delivers
 *   trusted `pointerdown`/`touchstart`/`pointerup`/`touchend`, the compatibility mouse events and the
 *   `click`, hit-tested by the engine.
 * - **Gestures that move** (pinch, twist, pan, a zone drag) are real in Chromium: the DevTools
 *   protocol (`Input.dispatchTouchEvent`) feeds the touch points through the same pipeline as a
 *   touch screen. WebKit has no such channel in Playwright (its touchscreen only taps), so there
 *   the page receives the event sequence WebKit itself emits for a finger, dispatched from script:
 *   for every finger that goes down, moves or lifts, a `PointerEvent` (`pointerType: "touch"`,
 *   `buttons` 1 while down) and then a `TouchEvent` built from WebKit's own `document.createTouch`.
 *   The engine's layout, event dispatch through the shadow DOM, listeners, `preventDefault`,
 *   transforms and paint are all WebKit's; only the event source is script, so the events are not
 *   trusted and there is no native scrolling or browser zoom behind them.
 *   Each finger is hit-tested where it goes down; its touch events, and its pointer events unless
 *   another element captures the pointer, target that element, as touch input does in a browser
 *   (implicit pointer capture). Pointer capture for the synthetic pointer ids is kept in the page,
 *   because WebKit refuses to capture a pointer it does not know.
 */

export interface TouchPoint {
    x: number;
    y: number;
}

/** First synthetic pointer id in WebKit, clear of the mouse (1) and the touchscreen's real ids. */
const SYNTHETIC_POINTER_ID = 100;

/**
 * Drives one touch gesture. `frames` is a list of touch-point sets, one entry per finger in a fixed
 * order: the first frame puts the fingers down, every later frame moves them, and they lift at the
 * last frame's points. `beforeFrame` runs before each later frame, with its index, for checks in the
 * middle of a gesture.
 */
export async function touchGesture(
    page: Page,
    browserName: string,
    frames: TouchPoint[][],
    { beforeFrame }: { beforeFrame?: (index: number) => Promise<void> } = {},
): Promise<void> {
    if (browserName === "chromium") {
        const session = await page.context().newCDPSession(page);
        const points = (frame: TouchPoint[]) => frame.map((point, id) => ({ x: point.x, y: point.y, id }));
        await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: points(frames[0]) });
        for (const [index, frame] of frames.entries()) {
            if (index === 0) continue;
            await beforeFrame?.(index);
            await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: points(frame) });
            await nextFrame(page);
        }
        await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
        await session.detach();
    } else {
        await page.evaluate(installSyntheticTouch, SYNTHETIC_POINTER_ID);
        await page.evaluate(frame => window.__syntheticTouch!.start(frame), frames[0]);
        for (const [index, frame] of frames.entries()) {
            if (index === 0) continue;
            await beforeFrame?.(index);
            await page.evaluate(points => window.__syntheticTouch!.move(points), frame);
            await nextFrame(page);
        }
        await page.evaluate(() => window.__syntheticTouch!.end());
    }
    await nextFrame(page);
    await nextFrame(page);
}

/** Two fingers on either side of `centre`, `radius` px from it, turned by `degrees` in steps. */
export function twist(centre: TouchPoint, radius: number, degrees: number, steps = 12): TouchPoint[][] {
    const frames: TouchPoint[][] = [];
    for (let step = 0; step <= steps; step++) {
        const angle = ((degrees * step) / steps) * (Math.PI / 180);
        const dx = Math.cos(angle) * radius;
        const dy = Math.sin(angle) * radius;
        frames.push([
            { x: centre.x - dx, y: centre.y - dy },
            { x: centre.x + dx, y: centre.y + dy },
        ]);
    }
    return frames;
}

/** Fingers moving together by (dx, dy) in steps. */
export function drag(starts: TouchPoint[], dx: number, dy: number, steps = 10): TouchPoint[][] {
    const frames: TouchPoint[][] = [];
    for (let step = 0; step <= steps; step++) {
        frames.push(starts.map(start => ({ x: start.x + (dx * step) / steps, y: start.y + (dy * step) / steps })));
    }
    return frames;
}

/** Two fingers either side of `centre` along a diagonal, spreading from `from` to `to` px apart. */
export function pinch(centre: TouchPoint, from: number, to: number, steps = 10): TouchPoint[][] {
    const frames: TouchPoint[][] = [];
    for (let step = 0; step <= steps; step++) {
        const half = (from + ((to - from) * step) / steps) / 2 / Math.SQRT2;
        frames.push([
            { x: centre.x - half, y: centre.y - half },
            { x: centre.x + half, y: centre.y + half },
        ]);
    }
    return frames;
}

function nextFrame(page: Page): Promise<unknown> {
    return page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)));
}

interface SyntheticTouch {
    start: (points: TouchPoint[]) => void;
    move: (points: TouchPoint[]) => void;
    end: () => void;
}

declare global {
    interface Window {
        __syntheticTouch?: SyntheticTouch;
    }
}

/** Runs in the page (WebKit): installs `window.__syntheticTouch` once per document. */
function installSyntheticTouch(firstPointerId: number): void {
    if (window.__syntheticTouch) return;

    /** The innermost element at a point, through open shadow roots. */
    const hit = (point: { x: number; y: number }): Element => {
        let element = document.elementFromPoint(point.x, point.y) ?? document.documentElement;
        while (element.shadowRoot) {
            const inner = element.shadowRoot.elementFromPoint(point.x, point.y);
            if (!inner || inner === element) break;
            element = inner;
        }
        return element;
    };

    const captured = new Map<number, Element>();
    const isSynthetic = (pointerId: number) => pointerId >= firstPointerId && pointerId < firstPointerId + 10;
    const nativeSet = Element.prototype.setPointerCapture;
    const nativeRelease = Element.prototype.releasePointerCapture;
    const nativeHas = Element.prototype.hasPointerCapture;
    Element.prototype.setPointerCapture = function (pointerId: number) {
        if (!isSynthetic(pointerId)) return nativeSet.call(this, pointerId);
        captured.set(pointerId, this);
    };
    Element.prototype.releasePointerCapture = function (pointerId: number) {
        if (!isSynthetic(pointerId)) return nativeRelease.call(this, pointerId);
        if (captured.get(pointerId) === this) captured.delete(pointerId);
    };
    Element.prototype.hasPointerCapture = function (pointerId: number) {
        if (!isSynthetic(pointerId)) return nativeHas.call(this, pointerId);
        return captured.get(pointerId) === this;
    };

    interface Finger {
        id: number;
        x: number;
        y: number;
        target: Element;
    }
    let fingers: Finger[] = [];

    const createTouch = (document as unknown as { createTouch: (...args: unknown[]) => Touch }).createTouch.bind(
        document,
    );
    const createTouchList = (
        document as unknown as { createTouchList: (...touches: Touch[]) => TouchList }
    ).createTouchList.bind(document);
    const touchOf = (finger: Finger) =>
        createTouch(
            window,
            finger.target,
            finger.id,
            finger.x + window.scrollX,
            finger.y + window.scrollY,
            finger.x,
            finger.y,
        );

    const pointer = (type: string, finger: Finger, primary: boolean) => {
        // Touch pointers are implicitly captured by the element they went down on.
        const target = type === "pointerdown" ? finger.target : (captured.get(finger.id) ?? finger.target);
        target.dispatchEvent(
            new PointerEvent(type, {
                bubbles: true,
                cancelable: type !== "pointerup",
                composed: true,
                pointerId: finger.id,
                pointerType: "touch",
                isPrimary: primary,
                button: type === "pointermove" ? -1 : 0,
                buttons: type === "pointerup" ? 0 : 1,
                width: 1,
                height: 1,
                pressure: type === "pointerup" ? 0 : 0.5,
                clientX: finger.x,
                clientY: finger.y,
                screenX: finger.x,
                screenY: finger.y,
            }),
        );
        if (type === "pointerup") captured.delete(finger.id);
    };

    // WebKit's TouchEvent constructor takes TouchLists (from document.createTouchList), not arrays.

    /** A touch event on the changed finger's own target, listing every finger still down. */
    const touch = (type: string, changed: Finger, down: Finger[]) => {
        const touches = createTouchList(...down.map(touchOf));
        const targetTouches = createTouchList(...down.filter(f => f.target === changed.target).map(touchOf));
        changed.target.dispatchEvent(
            new TouchEvent(type, {
                bubbles: true,
                cancelable: true,
                composed: true,
                touches,
                targetTouches,
                changedTouches: createTouchList(touchOf(changed)),
            } as unknown as TouchEventInit),
        );
    };

    window.__syntheticTouch = {
        start(points) {
            fingers = [];
            points.forEach((point, index) => {
                const finger = { id: firstPointerId + index, x: point.x, y: point.y, target: hit(point) };
                fingers.push(finger);
                pointer("pointerdown", finger, index === 0);
                touch("touchstart", finger, fingers);
            });
        },
        move(points) {
            points.forEach((point, index) => {
                const finger = fingers[index];
                finger.x = point.x;
                finger.y = point.y;
                pointer("pointermove", finger, index === 0);
            });
            // One touchmove per target for the frame, as a browser coalesces the fingers that moved
            // together.
            const touches = createTouchList(...fingers.map(touchOf));
            for (const target of new Set(fingers.map(f => f.target))) {
                const here = createTouchList(...fingers.filter(f => f.target === target).map(touchOf));
                target.dispatchEvent(
                    new TouchEvent("touchmove", {
                        bubbles: true,
                        cancelable: true,
                        composed: true,
                        touches,
                        targetTouches: here,
                        changedTouches: here,
                    } as unknown as TouchEventInit),
                );
            }
        },
        end() {
            const lifting = [...fingers];
            lifting.forEach((finger, index) => {
                pointer("pointerup", finger, index === 0);
                fingers = fingers.filter(f => f !== finger);
                touch("touchend", finger, fingers);
            });
        },
    };
}
