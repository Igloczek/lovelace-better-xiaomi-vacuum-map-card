import { css, CSSResultGroup, html, nothing, TemplateResult } from "lit";
import { styleMap } from "lit/directives/style-map.js";
import { conditional } from "../utils";
import type { ColorVariables } from "../types/types";
import { customElement, property, query } from "lit/decorators.js";
import { RootlessLitElement } from "./rootless-lit-element";
import { HaDropdown } from "../types/fixes";

interface DropdownEntry {
    icon: string;
    name: string;
    tooltip?: string;
    /** Exposed as `data-icon-id` on its list item, a documented styling hook. */
    id?: string;
}

@customElement("better-xvmc-dropdown-menu")
export class DropdownMenu<T extends DropdownEntry> extends RootlessLitElement {
    @property({ attribute: false })
    private values!: T[];

    @property({ attribute: false })
    private currentIndex!: number;

    @property({ attribute: false })
    private setValue!: (_: number) => void;

    @property({ attribute: false })
    private renderNameCollapsed!: boolean;

    @property({ attribute: false })
    private additionalClasses: string[] = [];

    /** Shown on the trigger in place of the current value's icon (a dropdown icon's spinner). */
    @property({ attribute: false })
    private triggerIcon?: string;

    /** Exposed as `data-menu-id` on the trigger, a documented styling hook. */
    @property({ attribute: false })
    private menuId?: string;

    /** The colours of its active entry's `color_rules` (#156), inline on the trigger. */
    @property({ attribute: false })
    private triggerStyle?: ColorVariables;

    /** Whether the trigger is busy, for a screen reader (`aria-busy`). */
    @property({ attribute: false })
    private busy = false;

    /** The trigger's name for a screen reader; the current entry's name when not given. */
    @property({ attribute: false })
    private label?: string;

    @query(".dropdown-menu")
    private menu: HaDropdown | undefined;

    /** The menu was opened from the keyboard: once shown, the focus goes into it. */
    private openedByKey = false;

    public override render(): TemplateResult {
        const currentValue = this.values[this.currentIndex];
        return html`
            <ha-dropdown
                distance="-50"
                class="dropdown-menu ${this.additionalClasses.join(" ")}"
                fixed="true"
                activatable
                @wa-after-show=${(): void => this.focusEntryAfterKeyOpen()}
                @wa-after-hide=${(): void => {
                    this.openedByKey = false;
                }}>
                <div
                    class="dropdown-menu-button clickable"
                    slot="trigger"
                    role="button"
                    tabindex="0"
                    aria-label="${this.label || currentValue?.tooltip || currentValue?.name || nothing}"
                    @keydown=${(e: KeyboardEvent): void => this.triggerKeyDown(e)}>
                    <paper-button
                        class="dropdown-menu-button-button"
                        data-menu-id=${this.menuId ?? nothing}
                        style=${styleMap(this.triggerStyle ?? {})}
                        aria-busy="${this.busy ? "true" : "false"}">
                        <ha-icon icon="${this.triggerIcon ?? currentValue.icon}" class="dropdown-icon"></ha-icon>
                    </paper-button>
                    ${conditional(
                        this.renderNameCollapsed,
                        () => html`
                            <div class="dropdown-menu-button-text">${currentValue.name}</div>`,
                    )}
                </div>
                ${this.values.map(
                    (mode, index) =>
                        html`
                        <div class="dropdown-list-item"
                             role="menuitemradio"
                             tabindex="-1"
                             aria-checked="${this.currentIndex === index ? "true" : "false"}"
                             aria-label="${mode.name || mode.tooltip || nothing}"
                             ?activated="${this.currentIndex === index}"
                             @click="${(): void => this.internalClick(index)}"
                             @keydown=${(e: KeyboardEvent): void => this.entryKeyDown(e, index)}
                             title="${mode.tooltip ?? ""}"
                             data-icon-id=${mode.id ?? nothing}
                        >
                            <div
                                class="dropdown-menu-entry clickable ${this.currentIndex === index ? "selected" : ""}">
                                <div
                                    class="dropdown-menu-entry-button-wrapper ${
                                        index === 0 ? "first" : ""
                                    } ${index === this.values.length - 1 ? "last" : ""} ${
                                        this.currentIndex === index ? "selected" : ""
                                    }">
                                    <paper-button
                                        class="dropdown-menu-entry-button ${this.currentIndex === index ? "selected" : ""}">
                                        <ha-icon icon="${mode.icon}"></ha-icon>
                                    </paper-button>
                                </div>
                                <div class="dropdown-menu-entry-text">${mode.name}</div>
                            </div>
                        </div>`,
                )}
            </ha-dropdown>
        `;
    }

    private internalClick(value: number): void {
        this.menu?.hideMenu();
        this.setValue(value);
    }

    private trigger(): HTMLElement | null {
        return this.querySelector<HTMLElement>(".dropdown-menu-button");
    }

    private entries(): HTMLElement[] {
        return [...this.querySelectorAll<HTMLElement>(".dropdown-list-item")];
    }

    /**
     * Enter, Space or the down arrow open the menu as a tap does: Home Assistant's dropdown opens on
     * its trigger's click. The focus then goes to the current entry (`focusEntryAfterKeyOpen`).
     */
    private triggerKeyDown(e: KeyboardEvent): void {
        if (e.target !== e.currentTarget || e.altKey || e.ctrlKey || e.metaKey) return;
        if (e.key !== "Enter" && e.key !== " " && e.key !== "ArrowDown") return;
        e.preventDefault();
        if (e.repeat) return;
        this.openedByKey = true;
        this.trigger()?.click();
    }

    private focusEntryAfterKeyOpen(): void {
        if (!this.openedByKey) return;
        this.openedByKey = false;
        const entries = this.entries();
        (entries[this.currentIndex] ?? entries[0])?.focus({ preventScroll: true });
    }

    /**
     * In the open menu the arrows, Home and End move between the entries, and Enter or Space chooses
     * one as a tap does and gives the focus back to the trigger. Escape and Tab close the menu in
     * Home Assistant's dropdown.
     */
    private entryKeyDown(e: KeyboardEvent, index: number): void {
        if (e.altKey || e.ctrlKey || e.metaKey) return;
        const entries = this.entries();
        const move: Record<string, number> = {
            ArrowDown: (index + 1) % entries.length,
            ArrowUp: (index - 1 + entries.length) % entries.length,
            Home: 0,
            End: entries.length - 1,
        };
        if (e.key in move) {
            e.preventDefault();
            e.stopPropagation();
            entries[move[e.key]]?.focus({ preventScroll: true });
            return;
        }
        if (e.key !== "Enter" && e.key !== " ") return;
        e.preventDefault();
        e.stopPropagation();
        if (e.repeat) return;
        this.internalClick(index);
        this.trigger()?.focus({ preventScroll: true });
    }

    public static override get styles(): CSSResultGroup {
        return css`
          .dropdown-menu {
              --ha-space-1: 0;
              --wa-border-style: none;
              --wa-border-radius-s: 25px;
              --wa-border-radius-m: 25px;
              --wa-border-radius-l: 25px;
              --mdc-menu-item-height: 50px;
              --mdc-theme-primary: transparent;
              --mdc-list-vertical-padding: 0px;
              --mdc-list-side-padding: 0px;
              --mdc-shape-medium: var(--map-card-internal-big-radius);
              --mdc-ripple-color: transparent;
          }

          .dropdown-menu-button {
            display: inline-flex;
          }

          .dropdown-menu-button-button {
            width: 50px;
            height: 50px;
            border-radius: var(--map-card-internal-big-radius);
            display: flex;
            justify-content: center;
            background-color: var(--map-card-internal-primary-color);
            align-items: center;
          }

          .dropdown-menu-button-text {
            display: inline-flex;
            line-height: 50px;
            background-color: transparent;
            padding-left: 10px;
            padding-right: 15px;
          }

          .dropdown-menu-entry {
            display: inline-flex;
            width: 100%;
          }

          .dropdown-menu-entry.selected {
            border-radius: var(--map-card-internal-big-radius);
            background-color: var(--map-card-internal-primary-color);
            color: var(--map-card-internal-primary-text-color);
          }

          .dropdown-menu-entry-button-wrapper.first:not(.selected) {
            border-top-left-radius: var(--map-card-internal-big-radius);
            border-top-right-radius: var(--map-card-internal-big-radius);
          }

          .dropdown-menu-entry-button-wrapper.last:not(.selected) {
            border-bottom-left-radius: var(--map-card-internal-big-radius);
            border-bottom-right-radius: var(--map-card-internal-big-radius);
          }

          .dropdown-menu-entry-button.selected {
            border-start-start-radius: var(--map-card-internal-big-radius);
            border-end-start-radius: var(--map-card-internal-big-radius);
            background-color: var(--map-card-internal-primary-color);
            color: var(--map-card-internal-primary-text-color);
          }

          .dropdown-menu-entry-button-wrapper {
            background-color: var(--map-card-internal-secondary-color);
            color: var(--map-card-internal-secondary-text-color);
            overflow: hidden;
          }

          .dropdown-menu-entry-button {
            width: 50px;
            height: 50px;
            display: flex;
            justify-content: center;
            align-items: center;
            background-color: var(--map-card-internal-secondary-color);
            color: var(--map-card-internal-secondary-text-color);
          }

          .dropdown-menu-entry-text {
            display: inline-flex;
            line-height: 50px;
            background-color: transparent;
            padding-left: 10px;
            padding-right: 15px;
          }
        `;
    }
}
