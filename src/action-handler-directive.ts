import { noChange } from "lit";
import { AttributePart, directive, Directive, DirectiveParameters } from "lit/directive.js";

import { ActionHandlerDetail, ActionHandlerOptions } from "custom-card-helpers/dist/types";
import { fireEvent } from "custom-card-helpers";
import { ACTION_HANDLER_CUSTOM_ELEMENT_NAME } from "./const";

const isTouch = "ontouchstart" in window || navigator.maxTouchPoints > 0;

/** Document events that end a pending hold. */
const CANCEL_EVENTS = ["touchcancel", "mouseout", "mouseup", "touchmove", "mousewheel", "wheel", "scroll"];

interface XiaomiVacuumMapCardActionHandlerInterface extends HTMLElement {
    holdTime: number;

    bind(element: Element, options: ActionHandlerOptions | undefined): void;
}

interface XiaomiVacuumMapCardActionHandlerElement extends HTMLElement {
    actionHandler?: boolean;
}

declare global {
    interface HASSDomEvents {
        action: ActionHandlerDetail;
    }
}

export class XiaomiVacuumMapCardActionHandler extends HTMLElement implements XiaomiVacuumMapCardActionHandlerInterface {
    public holdTime = 500;

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    public ripple: any;

    protected timer?: number;

    protected held = false;

    private dblClickTimeout?: number;

    constructor() {
        super();
        this.ripple = document.createElement("ha-ripple");
    }

    public connectedCallback(): void {
        Object.assign(this.style, {
            position: "absolute",
            width: isTouch ? "100px" : "50px",
            height: isTouch ? "100px" : "50px",
            transform: "translate(-50%, -50%)",
            pointerEvents: "none",
            zIndex: "999",
        });

        this.appendChild(this.ripple);
        this.ripple.primary = true;

        CANCEL_EVENTS.forEach(ev => document.addEventListener(ev, this.cancel, { passive: true }));
    }

    // The element is shared on `document.body` and is connected again whenever it is moved, so the
    // document listeners are removed here; each connect used to add another set of them.
    public disconnectedCallback(): void {
        CANCEL_EVENTS.forEach(ev => document.removeEventListener(ev, this.cancel));
    }

    private readonly cancel = (): void => {
        clearTimeout(this.timer);
        this.stopAnimation();
        this.timer = undefined;
    };

    public bind(element: XiaomiVacuumMapCardActionHandlerElement, options: ActionHandlerOptions): void {
        if (element.actionHandler) {
            return;
        }
        element.actionHandler = true;

        element.addEventListener("contextmenu", (ev: Event) => {
            const e = ev || window.event;
            if (e.preventDefault) {
                e.preventDefault();
            }
            if (e.stopPropagation) {
                e.stopPropagation();
            }
            e.cancelBubble = true;
            e.returnValue = false;
            return false;
        });

        const start = (ev: Event): void => {
            this.held = false;
            let x;
            let y;
            if ((ev as TouchEvent).touches) {
                x = (ev as TouchEvent).touches[0].pageX;
                y = (ev as TouchEvent).touches[0].pageY;
            } else {
                x = (ev as MouseEvent).pageX;
                y = (ev as MouseEvent).pageY;
            }

            this.timer = window.setTimeout(() => {
                this.startAnimation(x, y);
                this.held = true;
            }, this.holdTime);
        };

        const end = (ev: Event): void => {
            // Prevent mouse event if touch event
            ev.preventDefault();
            if (["touchend", "touchcancel"].includes(ev.type) && this.timer === undefined) {
                return;
            }
            clearTimeout(this.timer);
            this.stopAnimation();
            this.timer = undefined;
            if (this.held) {
                fireEvent(element, "action", { action: "hold" });
            } else if (options.hasDoubleClick) {
                if ((ev.type === "click" && (ev as MouseEvent).detail < 2) || !this.dblClickTimeout) {
                    this.dblClickTimeout = window.setTimeout(() => {
                        this.dblClickTimeout = undefined;
                        fireEvent(element, "action", { action: "tap" });
                    }, 250);
                } else {
                    clearTimeout(this.dblClickTimeout);
                    this.dblClickTimeout = undefined;
                    fireEvent(element, "action", { action: "double_tap" });
                }
            } else {
                fireEvent(element, "action", { action: "tap" });
            }
        };

        const handleEnter = (ev: KeyboardEvent): void => {
            if (ev.key !== "Enter") {
                return;
            }
            end(ev);
        };

        element.addEventListener("touchstart", start, { passive: true });
        element.addEventListener("touchend", end);
        element.addEventListener("touchcancel", end);

        element.addEventListener("mousedown", start, { passive: true });
        element.addEventListener("click", end);

        element.addEventListener("keyup", handleEnter);
    }

    private startAnimation(x: number, y: number): void {
        Object.assign(this.style, {
            left: `${x}px`,
            top: `${y}px`,
            display: null,
        });
        this.ripple.disabled = false;
        this.ripple.active = true;
        this.ripple.unbounded = true;
    }

    private stopAnimation(): void {
        this.ripple.active = false;
        this.ripple.disabled = true;
        this.style.display = "none";
    }
}

customElements.define(ACTION_HANDLER_CUSTOM_ELEMENT_NAME, XiaomiVacuumMapCardActionHandler);

/** The shared handler element, kept while it stays in the document; every bound control asks for it on every render. */
let currentActionHandler: XiaomiVacuumMapCardActionHandlerInterface | undefined;

const getActionHandler = (): XiaomiVacuumMapCardActionHandlerInterface => {
    if (currentActionHandler?.isConnected) return currentActionHandler;
    const body = document.body;
    const existing = body.querySelector<XiaomiVacuumMapCardActionHandler>(ACTION_HANDLER_CUSTOM_ELEMENT_NAME);
    if (existing) return (currentActionHandler = existing);

    const actionhandler = document.createElement(ACTION_HANDLER_CUSTOM_ELEMENT_NAME);
    body.appendChild(actionhandler);

    return (currentActionHandler = actionhandler);
};

export const actionHandlerBind = (
    element: XiaomiVacuumMapCardActionHandlerElement,
    options?: ActionHandlerOptions,
): void => {
    const handler: XiaomiVacuumMapCardActionHandlerInterface = getActionHandler();
    if (!handler) {
        return;
    }
    handler.bind(element, options);
};

export const actionHandler = directive(
    class extends Directive {
        override update(part: AttributePart, [options]: DirectiveParameters<this>): typeof noChange {
            actionHandlerBind(part.element as XiaomiVacuumMapCardActionHandlerElement, options);
            return noChange;
        }

        // eslint-disable-next-line @typescript-eslint/no-empty-function,@typescript-eslint/no-unused-vars
        render(_options?: ActionHandlerOptions): void {}
    },
);
