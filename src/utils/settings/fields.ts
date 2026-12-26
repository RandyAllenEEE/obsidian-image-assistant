import type { Control, Fields, Value } from "../../searchable-settings";
import { type SettingPath, type Stored, SettingsAccess } from "./access";

type Mapping<S, V> = [NonNullable<S>] extends [V]
  ? {
      fromStorage?: (stored: S) => V;
      toStorage?: (value: V) => S;
    }
  : {
      fromStorage: (stored: S) => V;
      toStorage: (value: V) => S;
    };

type Definition<T, P extends SettingPath<T>, C extends Control> = {
  name: string;
  desc?: string;
  path: P;
  control: C;
  aliases?: string[];
  visible?: () => boolean;
  validate?: (value: Value<C>) => boolean;
  validationMessage?: string;
  onChanged?: (value: Stored<T, P>) => void | Promise<void>;
  refresh?: () => void;
} & Mapping<Stored<T, P>, Value<C>>;

/** Keep the search identifier independent of the storage key. */
export function fieldsFor<T>(
  rows: Pick<Fields, "field">,
  settings: SettingsAccess<T>
): { field<P extends SettingPath<T>, C extends Control>(def: Definition<T, P, C>): void } {
  return {
    field<P extends SettingPath<T>, C extends Control>(def: Definition<T, P, C>) {
      const read = () => {
        const stored = settings.read(def.path);
        return def.fromStorage ? def.fromStorage(stored) : (stored as unknown as Value<C>);
      };
      const change = async (input: Value<C>) => {
        const kind = def.control.type;
        if (kind === "number" || kind === "slider") {
          if (typeof input !== "number" || !Number.isFinite(input)) return;
        } else if (typeof input !== (kind === "toggle" ? "boolean" : "string")) return;
        if (def.validate && !def.validate(input)) return;
        if (
          def.control.type === "dropdown" &&
          !Object.prototype.hasOwnProperty.call(def.control.options, String(input))
        )
          return;
        const value = def.toStorage ? def.toStorage(input) : (input as unknown as Stored<T, P>);
        if (Object.is(settings.read(def.path), value)) return;
        const isCurrent = settings.beginEdit(def.path);
        const saved = settings.write(def.path, value);
        try {
          def.refresh?.();
        } finally {
          await saved;
        }
        // A → B → A has the same final value as the first edit, but only the last hook may run.
        if (isCurrent() && Object.is(settings.read(def.path), value)) {
          await def.onChanged?.(value);
        }
      };
      const check = def.validate;
      const control = check ? {
        ...def.control,
        validate: (input: Value<C>) => check(input) ? undefined : def.validationMessage ?? def.name
      } : def.control;
      rows.field(def.name, def.desc, control, read, change, def.aliases, def.visible, def.path);
    }
  };
}

const editsByOwner = new WeakMap<{ settings: unknown }, Map<string, number>>();

export function settingsOf<T>(owner: {
  settings: T;
  settingsWriter?: { isClosed(): boolean };
  persistSettings?(): Promise<void>;
  saveSettings(): Promise<void>;
}): SettingsAccess<T> {
  let edits = editsByOwner.get(owner);
  if (!edits) {
    edits = new Map();
    editsByOwner.set(owner, edits);
  }
  return new SettingsAccess(
    () => owner.settings,
    () => owner.persistSettings?.() ?? owner.saveSettings(),
    { isClosed: () => owner.settingsWriter?.isClosed() ?? false },
    edits
  );
}
