// noinspection CssUnresolvedCustomProperty
import { css, CSSResultGroup, svg, SVGTemplateResult } from "lit";
import { forwardHaptic } from "custom-card-helpers";

import { Context } from "./context";
import { IconConfig, PointType, PointWithRepeatsType, PredefinedPointConfig } from "../../types/types";
import { deleteFromArray, getDynamicPredefinedSelectionItems, hasCoordinates } from "../../utils";
import { MapMode } from "../map_mode/map-mode";
import { HomeAssistantFixed } from "../../types/fixes";
import { PredefinedMapObject } from "./predefined-map-object";

export class PredefinedPoint extends PredefinedMapObject {
    private readonly _config: PredefinedPointConfig;
    private readonly _iconConfig: IconConfig;

    constructor(config: PredefinedPointConfig, context: Context) {
        super(config, context);
        this._config = config;
        this._iconConfig =
            this._config.icon ??
            ({
                x: this._config.position[0],
                y: this._config.position[1],
                name: "mdi:map-marker",
            } as IconConfig);
    }

    public static getFromEntities(
        newMode: MapMode,
        hass: HomeAssistantFixed | undefined,
        contextCreator: () => Context,
    ): PredefinedPoint[] {
        return newMode.predefinedSelections
            .map(ps => ps as PredefinedPointConfig)
            .filter(pzc => typeof pzc.position === "string")
            .map(pzc => (pzc.position as string).split(".attributes."))
            .flatMap(p => getDynamicPredefinedSelectionItems(hass, p))
            .filter((p): p is PointType => hasCoordinates(p, 2))
            .map(
                p =>
                    new PredefinedPoint(
                        {
                            position: p,
                            label: undefined,
                            icon: {
                                x: p[0],
                                y: p[1],
                                name: "mdi:map-marker",
                            },
                        },
                        contextCreator(),
                    ),
            );
    }

    public render(): SVGTemplateResult {
        return svg`
            <g class="predefined-point-wrapper ${this._selected ? "selected" : ""}">
                ${this.renderIcon(this._iconConfig, () => void this._click(), "predefined-point-icon-wrapper")}
                ${this.renderLabelPill(this._config.label, "predefined-point-label", this._iconConfig, this._selected ? "check" : undefined)}
            </g>
        `;
    }

    public selectionKey(): string {
        return JSON.stringify(this._config.position);
    }

    public toVacuum(repeats: number | null = null): PointType | PointWithRepeatsType {
        if (typeof this._config.position === "string") {
            return [0, 0];
        }
        if (repeats === null) {
            return this._config.position;
        }
        return [...this._config.position, repeats];
    }

    private async _click(): Promise<void> {
        this._toggleSelected();
        forwardHaptic("selection");
        if (this._selected) {
            const previous = this._context.selectedPredefinedPoint().pop();
            if (previous !== undefined) {
                previous._selected = false;
            }
            this._context.selectedPredefinedPoint().push(this);
        } else {
            deleteFromArray(this._context.selectedPredefinedPoint(), this);
        }
        if (await this._context.runImmediately()) {
            this._selected = false;
            deleteFromArray(this._context.selectedPredefinedPoint(), this);
            this._context.selectionChanged();
            return;
        }
        this.update();
    }

    public static override get styles(): CSSResultGroup {
        return css`
            .predefined-point-icon-wrapper {
                /* Not dead: WebKit paints this foreignObject HTML at its x/y (test/visual/paint.spec.ts). */
                x: var(--x-icon);
                y: var(--y-icon);
                height: var(--map-card-internal-predefined-point-icon-wrapper-size);
                width: var(--map-card-internal-predefined-point-icon-wrapper-size);
                border-radius: var(--map-card-internal-small-radius);
                transform-box: fill-box;
                overflow: hidden;
                transform: translate(
                        calc(var(--map-card-internal-predefined-point-icon-wrapper-size) / -2),
                        calc(var(--map-card-internal-predefined-point-icon-wrapper-size) / -2)
                    )
                    scale(calc(1 / var(--map-scale)))
                    rotate(calc(-1 * var(--map-rotation, 0deg)));
                background: var(--map-card-internal-predefined-point-icon-background-color);
                color: var(--map-card-internal-predefined-point-icon-color);
                --mdc-icon-size: var(--map-card-internal-predefined-point-icon-size);
                transition: color var(--map-card-internal-transitions-duration) ease,
                    background var(--map-card-internal-transitions-duration) ease;
            }


            .predefined-point-wrapper.selected > * > .predefined-point-icon-wrapper {
                background: var(--map-card-internal-predefined-point-icon-background-color-selected);
                color: var(--map-card-internal-predefined-point-icon-color-selected);
            }

        `;
    }
}
