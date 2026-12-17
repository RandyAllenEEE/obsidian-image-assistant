import { expect, test } from "vitest";
import { SettingsAccess } from "../../src/utils/settings/access";
import { fieldsFor } from "../../src/utils/settings/fields";
import type { Fields } from "../../src/searchable-settings";

test("uses live typed paths without overwriting siblings, creating keys or mutating a store", async () => {
    const original = { section: { enabled: true, size: 2 }, untouched: { a: 1 } };
    let state = original;
    let calls = 0;
    const settings = new SettingsAccess(
        () => state,
        async (next) => {
            state = next;
            calls++;
        },
        true
    );
    await settings.write("section.enabled", false);
    expect(original.section.enabled).toBe(true);
    expect(state.untouched).toBe(original.untouched);
    expect(settings.read("section.enabled")).toBe(false);
    await settings.write("section.enabled", false);
    expect(calls).toBe(1);
    for (const path of [
        "section.missing",
        "__proto__.enabled",
        "constructor",
        "section.prototype",
        "section"
    ]) {
        await expect(settings.write(path as "section.enabled", true)).rejects.toThrow();
    }
    const checkTypes = async () => {
        // @ts-expect-error wrong scalar type
        await settings.write("section.size", true);
        // @ts-expect-error unsupported path
        settings.read("section.missing");
    };
    void checkTypes;
    expect(state.section).toEqual({ enabled: false, size: 2 });
    expect(Object.keys(state)).toEqual(["section", "untouched"]);
});

test("validates and converts values, reports apply failures without repeating a successful save", async () => {
    let read!: () => string;
    let change!: (v: string) => Promise<void>;
    const rows = {
        field: (...args: unknown[]) => {
            read = args[3] as typeof read;
            change = args[4] as typeof change;
        }
    } as Pick<Fields, "field">;
    const data = { size: 1 };
    let saves = 0;
    const access = new SettingsAccess(
        () => data,
        async () => {
            saves++;
        }
    );
    fieldsFor(rows, access).field({
        name: "size",
        control: { type: "text" },
        path: "size",
        validate: (input) => Number(input) > 0,
        fromStorage: String,
        toStorage: Number,
        onChanged: () => {
            throw Error("apply");
        }
    });
    await change("-2");
    expect(read()).toBe("1");
    await expect(change("3")).rejects.toThrow("apply");
    expect(read()).toBe("3");
    expect(saves).toBe(1);
});
