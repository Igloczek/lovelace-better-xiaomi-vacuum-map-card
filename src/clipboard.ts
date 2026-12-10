/**
 * Copies text for the editor's copy buttons and resolves to whether the browser took it, so the
 * editor never says "Copied!" for a copy that did not happen. The textarea and `execCommand` copy
 * works on most frontends; the clipboard API is tried when it did not. Browsers leave
 * `navigator.clipboard` undefined outside a secure context (Home Assistant over plain http to a LAN
 * address), and its write rejects when the document is not focused, so neither may throw out of a
 * click. The focus goes back where it was: the temporary textarea would otherwise leave it on the
 * page, away from the button the user pressed.
 */
export async function copyMessage(val: string): Promise<boolean> {
    const previous = deepActiveElement();
    const selBox = document.createElement("textarea");
    selBox.style.position = "fixed";
    selBox.style.left = "0";
    selBox.style.top = "0";
    selBox.style.opacity = "0";
    selBox.value = val;
    document.body.appendChild(selBox);
    selBox.focus();
    selBox.select();
    let copied = false;
    try {
        copied = document.execCommand("copy") === true;
    } catch {
        copied = false;
    }
    document.body.removeChild(selBox);
    previous?.focus({ preventScroll: true });
    if (typeof navigator.clipboard?.writeText !== "function") return copied;
    if (copied) {
        // Written there too, as before; `execCommand` already succeeded, so its answer is enough.
        navigator.clipboard.writeText(val).catch(() => undefined);
        return true;
    }
    try {
        await navigator.clipboard.writeText(val);
        return true;
    } catch {
        return false;
    }
}

/** The focused element, inside shadow roots. */
function deepActiveElement(): HTMLElement | undefined {
    let element: Element | null = document.activeElement;
    while (element?.shadowRoot?.activeElement) element = element.shadowRoot.activeElement;
    return element instanceof HTMLElement && element !== document.body ? element : undefined;
}
