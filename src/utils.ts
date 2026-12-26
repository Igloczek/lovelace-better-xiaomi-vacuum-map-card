import { HomeAssistantFixed } from "./types/fixes";

export function stopEvent(event: MouseEvent | TouchEvent): void {
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
}

export function deleteFromArray<T>(array: T[], entry: T): number {
    const index = array.indexOf(entry, 0);
    if (index > -1) {
        array.splice(index, 1);
    }
    return index;
}

export function conditional<T>(condition: boolean, content: () => T): T | null {
    return condition ? content() : null;
}

/**
 * A control's hover title: in the card editor's preview it names the control's id (`tile_id: battery`)
 * so a user can find it for card-mod; a control without an id keeps its tooltip, never "undefined".
 */
export function editorTitle(isInEditor: boolean, key: string, id: string | undefined, tooltip?: string): string {
    return isInEditor && id !== undefined ? `${key}: ${id}` : (tooltip ?? "");
}

/** Sets a documented styling hook (`data-tile-id`, ...) on an element, or removes it when there is no value. */
export function setDataAttribute(element: Element, name: string, value: string | undefined): void {
    if (value === undefined || value === "") element.removeAttribute(name);
    else if (element.getAttribute(name) !== value) element.setAttribute(name, value);
}

/** A plain object: not `null` and not an array. */
export function isMapping(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The message of an `Error` or of the `{ code, message }` object Home Assistant rejects with. */
export function errorMessage(e: unknown): string {
    if (e instanceof Error) return e.message;
    if (e && typeof e === "object" && typeof (e as { message?: unknown }).message === "string") {
        return (e as { message: string }).message;
    }
    return String(e);
}

export function getDynamicPredefinedSelectionItems(hass: HomeAssistantFixed | undefined, source: string[]): unknown[] {
    const entity = hass?.states[source[0]];
    if (!entity) {
        return [];
    }

    const value = source.length === 2 ? entity.attributes[source[1]] : entity.state;

    if (value === undefined || value === null) {
        return [];
    }

    try {
        const parsed = typeof value === "string" ? JSON.parse(value) : value;
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
}

/** Whether an item of an entity's list starts with `count` coordinates: finite numbers, or text that is one. */
export function hasCoordinates(item: unknown, count: number): boolean {
    if (!Array.isArray(item) || item.length < count) return false;
    return item
        .slice(0, count)
        .every(
            v => (typeof v === "number" || (typeof v === "string" && v.trim() !== "")) && Number.isFinite(Number(v)),
        );
}

/**
 * A whole number written as a number or as text (`2`, `"2"`, `" 2 "`, `"2.0"`), or undefined for
 * anything else: `null`, `""`, a list, a boolean, `1.5` or a word, which `Number()` alone would
 * read as 0, 2, 1 and so on.
 */
export function wholeNumber(value: unknown): number | undefined {
    if (typeof value === "number") return Number.isInteger(value) ? value : undefined;
    if (typeof value !== "string" || value.trim() === "") return undefined;
    const number = Number(value);
    return Number.isInteger(number) ? number : undefined;
}

/** `index` wrapped into `0..length - 1`, negatives counting back from the end (`-1` is the last). */
export function wrapIndex(index: number, length: number): number {
    return (((index % length) + length) % length) + 0;
}
