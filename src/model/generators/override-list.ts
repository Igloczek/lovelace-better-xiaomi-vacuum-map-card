/** What the icon and tile generators need of a config entry. */
interface Overridable {
    readonly replace_config?: boolean;
    readonly order?: number;
}

/**
 * The generated icons or tiles with the user's overrides applied: an entry whose id the user also
 * configured is replaced by the user's entries with that id (merged over it with `replace_config`),
 * and a generated id is kept once.
 */
export class OverrideList<T extends Overridable> {
    private readonly _items: T[] = [];

    constructor(
        private readonly _userDefined: T[],
        private readonly _idOf: (item: T) => string | undefined,
    ) {}

    public addAll(items: T[]): void {
        items.forEach(item => this.add(item));
    }

    public add(item: T): void {
        const id = this._idOf(item);
        if (id && this._items.map(i => this._idOf(i)).includes(id)) {
            return;
        }
        if (id && this._userDefined.some(i => this._idOf(i) === id)) {
            this._userDefined
                .filter(i => this._idOf(i) === id)
                .forEach(i => {
                    if (i.replace_config) {
                        this._items.push({ ...item, ...i });
                    } else {
                        this._items.push(i);
                    }
                });
            return;
        }
        this._items.push(item);
    }

    public get items(): T[] {
        return this._items;
    }
}

/** Sorts by `order`; entries without one keep their place after those with one. */
export function sortByOrder(a: Overridable, b: Overridable): number {
    if (a.order === undefined && b.order === undefined) return 0;
    if (a.order === undefined) return 1;
    if (b.order === undefined) return -1;
    return a.order - b.order;
}
