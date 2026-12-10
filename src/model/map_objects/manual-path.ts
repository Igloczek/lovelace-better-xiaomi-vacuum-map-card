// noinspection CssUnresolvedCustomProperty

import { css, CSSResultGroup, svg, SVGTemplateResult } from "lit";

import { Context } from "./context";
import { MapObject } from "./map-object";
import { PointType } from "../../types/types";

/**
 * One tapped point of a manual path, kept in vacuum coordinates (see `ManualPoint`): the tap is
 * converted at once, so a resize, a phone rotation or a new camera frame cannot move it.
 */
export class PathPoint extends MapObject {
    /** The point in vacuum coordinates, rounded as `coordinates_rounding` asks. */
    public readonly vacuum: PointType;

    /** `x` and `y` are the tap in the overlay's layout pixels. */
    constructor(x: number, y: number, context: Context) {
        super(context);
        this.vacuum = this.scaledMapToVacuum(x, y);
    }

    /** Where the point is drawn now, in layout pixels. */
    public mapPosition(): PointType {
        return this.vacuumToScaledMap(this.vacuum[0], this.vacuum[1]);
    }

    renderMask([x, y]: PointType): SVGTemplateResult {
        return svg`
            <circle style="r: var(--radius)"
                    cx="${x}"
                    cy="${y}"
                    fill="black">
            </circle>`;
    }

    render(): SVGTemplateResult {
        const [x, y] = this.mapPosition();
        return svg`
            <circle class="manual-path-point"
                    cx="${x}"
                    cy="${y}">
            </circle>`;
    }
}

export class ManualPath extends MapObject {
    constructor(
        public points: PathPoint[],
        context: Context,
    ) {
        super(context);
    }

    public render(): SVGTemplateResult {
        if (this.points.length === 0) {
            return svg``;
        }
        const mapped = this.points.map(p => p.mapPosition());
        const pointsX = mapped.map(p => p[0]);
        const pointsY = mapped.map(p => p[1]);
        const maxX = Math.max(...pointsX);
        const minX = Math.min(...pointsX);
        const maxY = Math.max(...pointsY);
        const minY = Math.min(...pointsY);
        return svg`
            <g class="manual-path-wrapper">
                <defs>
                    <mask id="manual-path-circles-filter">
                        <rect x="${minX}" y="${minY}" width="${maxX - minX}" height="${maxY - minY}"
                              fill="white"></rect>
                        ${this.points.map((p, i) => p.renderMask(mapped[i]))}
                    </mask>
                </defs>
                ${this.points.map(p => p.render())}
                <polyline class="manual-path-line"
                          points="${mapped.map(([x, y]) => `${x},${y}`).join(" ")}"
                          mask="url(#manual-path-circles-filter)">
                </polyline>
            </g>
        `;
    }

    public toVacuum(repeats: number | null = null): ([number, number] | [number, number, number])[] {
        return this.points.map(p => {
            const [x, y] = p.vacuum;
            if (repeats === null) {
                return [x, y];
            }
            return [x, y, repeats];
        });
    }

    public addPoint(x: number, y: number): void {
        this.points.push(new PathPoint(x, y, this._context));
    }

    public clear(): void {
        this.points = [];
    }

    public removeLast(): void {
        this.points.pop();
    }

    public static override get styles(): CSSResultGroup {
        return css`
            .manual-path-wrapper {
                --radius: calc(var(--map-card-internal-manual-path-point-radius) / var(--map-scale));
            }

            .manual-path-line {
                fill: transparent;
                stroke: var(--map-card-internal-manual-path-line-color);
                stroke-width: calc(var(--map-card-internal-manual-path-line-width) / var(--map-scale));
            }

            .manual-path-point {
                r: var(--radius);
                stroke: var(--map-card-internal-manual-path-point-line-color);
                fill: var(--map-card-internal-manual-path-point-fill-color);
                stroke-width: calc(var(--map-card-internal-manual-path-point-line-width) / var(--map-scale));
            }
        `;
    }
}
