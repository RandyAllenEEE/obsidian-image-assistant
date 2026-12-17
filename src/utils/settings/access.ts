type Primitive = string | number | boolean;
type Blocked = "__proto__" | "prototype" | "constructor";
type Keys<T> = Exclude<keyof T & string, Blocked>;

/** Arrays, dictionaries and dynamic keys need an explicit binding. */
export type SettingPath<T, D extends number = 7> = D extends 0
  ? never
  : string extends keyof T
  ? never
  : {
      [K in Keys<T>]-?: NonNullable<T[K]> extends Primitive
        ? K
        : NonNullable<T[K]> extends readonly unknown[]
        ? never
        : `${K}.${SettingPath<NonNullable<T[K]>, [0, 0, 1, 2, 3, 4, 5, 6][D]>}`;
    }[Keys<T>];

export type Stored<T, P> = P extends `${infer Key}.${infer Rest}`
  ? Key extends keyof T
    ? Stored<NonNullable<T[Key]>, Rest>
    : never
  : P extends keyof T
  ? T[P]
  : never;

function field(root: unknown, path: string, optional: readonly string[]) {
  const keys = path.split(".");
  let cursor = root;
  for (const key of keys) {
    if (
      !key ||
      ["__proto__", "prototype", "constructor"].includes(key) ||
      !cursor ||
      typeof cursor !== "object" ||
      Array.isArray(cursor) ||
      (!Object.prototype.hasOwnProperty.call(cursor, key) && !(keys.length === 1 && optional.includes(path)))
    ) {
      throw new Error("Invalid settings path");
    }
    cursor = (cursor as Record<string, unknown>)[key];
  }
  if (cursor !== undefined && !["string", "number", "boolean"].includes(typeof cursor)) {
    throw new Error("Expected a scalar setting");
  }
  return { keys, value: cursor };
}

export class SettingsAccess<T> {
  constructor(
    private readonly current: () => T,
    private readonly save: (next: T) => Promise<void>,
    private readonly options: {
      immutable?: boolean;
      optional?: readonly SettingPath<T>[];
      isClosed?: () => boolean;
    } = {},
    private readonly edits = new Map<string, number>()
  ) {}

  /** Track the latest intent even if refreshing the settings tree rebuilds the control. */
  beginEdit(path: SettingPath<T>): () => boolean {
    const revision = (this.edits.get(path) ?? 0) + 1;
    this.edits.set(path, revision);
    return () => !this.isClosed() && this.edits.get(path) === revision;
  }

  isClosed(): boolean { return this.options.isClosed?.() ?? false; }

  read<P extends SettingPath<T>>(path: P): Stored<T, P> {
    return field(this.current(), path, this.options.optional ?? []).value as Stored<T, P>;
  }

  async write<P extends SettingPath<T>>(path: P, value: Stored<T, P>): Promise<void> {
    if (this.isClosed()) return;
    const original = this.current();
    const { keys, value: before } = field(original, path, this.options.optional ?? []);
    if (Object.is(before, value)) return;
    if (
      (before !== undefined && typeof value !== typeof before) ||
      !["string", "number", "boolean"].includes(typeof value) ||
      (typeof value === "number" && !Number.isFinite(value))
    ) {
      throw new Error("Invalid settings value");
    }
    const next = this.options.immutable ? { ...original } : original;
    let parent = next as Record<string, unknown>;
    for (const key of keys.slice(0, -1)) {
      const child = parent[key] as Record<string, unknown>;
      parent = this.options.immutable ? (parent[key] = { ...child }) : child;
    }
    parent[keys[keys.length - 1]] = value;
    return this.save(next);
  }
}
