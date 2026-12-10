// noinspection CssUnresolvedCustomProperty
import { css, CSSResultGroup, svg, SVGTemplateResult } from "lit";

import { Context } from "./context";
import { MapPoint } from "./map-point";
import { PointType, PointWithRepeatsType } from "../../types/types";

/**
 * A tapped go-to target. The tap arrives in the overlay's layout pixels and is converted to vacuum
 * coordinates at once, as a manual zone is: layout pixels depend on the card's width and on the
 * camera image's pixel size (`realScale`), so a point kept in them would slide off the tapped spot
 * after a resize, a phone rotation or a new camera frame, and send the vacuum somewhere else.
 */
export class ManualPoint extends MapPoint {
    /** `x` and `y` are the tap in layout pixels; they are kept in vacuum coordinates. */
    constructor(x: number, y: number, context: Context) {
        super(x, y, context);
        [this._x, this._y] = this.scaledMapToVacuum(x, y);
    }

    public render(): SVGTemplateResult {
        const [x, y] = this.vacuumToScaledMap(this._x, this._y);
        return svg`
            <g class="manual-point-wrapper" style="--x-point:${x}px; --y-point:${y}px;">
                <circle class="manual-point"></circle>
            </g>
        `;
    }

    public toVacuum(repeats: number | null = null): PointType | PointWithRepeatsType {
        if (repeats === null) {
            return [this._x, this._y];
        }
        return [this._x, this._y, repeats];
    }

    public static override get styles(): CSSResultGroup {
        return css`
            .manual-point-wrapper {
                stroke: var(--map-card-internal-manual-point-line-color);
                stroke-width: calc(var(--map-card-internal-manual-point-line-width) / var(--map-scale));
                --radius: calc(var(--map-card-internal-manual-point-radius) / var(--map-scale));
            }

            .manual-point {
                cx: var(--x-point);
                cy: var(--y-point);
                r: var(--radius);
                fill: var(--map-card-internal-manual-point-fill-color);
            }
        `;
    }
}
