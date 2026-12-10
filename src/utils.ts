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
