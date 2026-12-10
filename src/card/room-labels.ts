import type { LabelConfig, RoomLabelOffsetConfig } from "../types/types";

/**
 * A room's label with the name its mode gives it (#133): `null` hides the name - the room shows like
 * a room without one (icon or badge only), and the label point stays where the selected badge goes -
 * a string replaces it, and undefined keeps the room's own name. A room with no label that is given a
 * name gets one where the card would put it: under the icon (as a camera room's), else on the middle
 * of the outline. A room with neither keeps no name. Only a configured room can lack a label: the
 * card labels every camera, detected and area room itself.
 */
export function nameLabel(
    label: LabelConfig | undefined,
    name: string | null | undefined,
    place: { icon?: { x: number; y: number }; outline?: number[][] },
): LabelConfig | undefined {
    if (name === undefined) return label;
    if (label) return { ...label, text: name ?? "" };
    if (name === null) return undefined;
    if (place.icon) return { text: name, x: place.icon.x, y: place.icon.y, offset_y: 35 };
    const outline = place.outline ?? [];
    if (outline.length === 0) return undefined;
    const sum = outline.reduce((acc, point) => [acc[0] + point[0], acc[1] + point[1]], [0, 0]);
    return { text: name, x: sum[0] / outline.length, y: sum[1] / outline.length };
}

/**
 * The label of a room whose icon is pinned (#136). A name the card placed itself (from the camera's
 * metadata, a colour detection or an area drawn from the area mapping) follows the icon and sits under
 * it, as under any configured icon. A configured label of an area drawn from the mapping keeps its text
 * and offsets and moves with the icon, as it moves with the icon the card places. A configured room's
 * own label point is honoured already and stays.
 */
export function labelAtPinnedIcon(
    label: LabelConfig | undefined,
    icon: { x: number; y: number },
    source: { placed: boolean; configuredLabel: boolean },
): LabelConfig | undefined {
    // A configured room is drawn from its own configuration: nothing was placed.
    if (!label || !source.placed) return label;
    if (source.configuredLabel) return { ...label, x: icon.x, y: icon.y };
    return { text: label.text, x: icon.x, y: icon.y, offset_y: 35 };
}

/**
 * A room label moved by a mode's `room_label_offsets` entry: the nudge is added to the offset the
 * card already gives the label (such as the step under an icon), in screen pixels. Only the label
 * moves; its anchor point, the icon and the outline stay where they are.
 */
export function nudgeLabel(
    label: LabelConfig | undefined,
    nudge: RoomLabelOffsetConfig | undefined,
): LabelConfig | undefined {
    if (!label || !nudge) return label;
    return {
        ...label,
        offset_x: (label.offset_x ?? 0) + (nudge.offset_x ?? 0),
        offset_y: (label.offset_y ?? 0) + (nudge.offset_y ?? 0),
    };
}
