import { nothing } from "lit";
import { Directive, directive, ElementPart, PartInfo, PartType } from "lit/directive.js";

import { isPressKey } from "./action-handler-directive";

export interface PressableOptions {
    /** The control's name for a screen reader, localized. */
    label: string;
    /** It cannot be pressed now: out of the Tab order and announced as unavailable. */
    disabled?: boolean;
    /** A toggle's state (the map lock), announced as pressed or not. */
    pressed?: boolean;
}

interface PressableElement extends HTMLElement {
    pressableBound?: boolean;
}

/**
 * Makes a control that answers a pointer's `click` a button for the keyboard and a screen reader:
 * `role="button"`, in the Tab order, named, and pressed by Enter (when it goes down) or Space (when
 * it comes up, as a native button). The key presses it by a `click`, so it does exactly what a tap
 * does. Used as an element binding: `<ha-icon ${pressable({ label })} @click=...>`; `undefined`
 * makes it a plain element again.
 *
 * Controls bound to `actionHandler` (icons, tiles, the run button) carry the same attributes in
 * their template and take their keys from the action handler, which keeps hold and double tap.
 */
export const pressable = directive(
    class extends Directive {
        constructor(partInfo: PartInfo) {
            super(partInfo);
            if (partInfo.type !== PartType.ELEMENT) throw new Error("pressable() is an element binding");
        }

        override update(part: ElementPart, [options]: [PressableOptions | undefined]): typeof nothing {
            const element = part.element as PressableElement;
            if (!options) {
                // Not a control now (a preset with nothing to activate): a plain element again.
                ["role", "tabindex", "aria-label", "aria-disabled", "aria-pressed"].forEach(name =>
                    element.removeAttribute(name),
                );
                return nothing;
            }
            element.setAttribute("role", "button");
            element.setAttribute("tabindex", options.disabled ? "-1" : "0");
            element.setAttribute("aria-label", options.label);
            setOptional(element, "aria-disabled", options.disabled ? "true" : undefined);
            setOptional(element, "aria-pressed", options.pressed === undefined ? undefined : `${options.pressed}`);
            if (!element.pressableBound) {
                element.pressableBound = true;
                bindKeys(element);
            }
            return nothing;
        }

        render(_options: PressableOptions | undefined): typeof nothing {
            return nothing;
        }
    },
);

function setOptional(element: Element, name: string, value: string | undefined): void {
    if (value === undefined) element.removeAttribute(name);
    else element.setAttribute(name, value);
}

function bindKeys(element: HTMLElement): void {
    let spaceDown = false;
    element.addEventListener("keydown", (ev: KeyboardEvent) => {
        if (!isPressKey(ev) || ev.target !== element || !element.hasAttribute("role")) return;
        ev.preventDefault();
        if (ev.repeat || !isPressableNow(element)) return;
        if (ev.key === "Enter") element.click();
        else spaceDown = true;
    });
    element.addEventListener("keyup", (ev: KeyboardEvent) => {
        if (ev.key !== " " || !spaceDown) return;
        spaceDown = false;
        if (!isPressableNow(element)) return;
        ev.preventDefault();
        element.click();
    });
    element.addEventListener("blur", () => (spaceDown = false));
}

function isPressableNow(element: HTMLElement): boolean {
    return element.getAttribute("role") === "button" && element.getAttribute("aria-disabled") !== "true";
}
