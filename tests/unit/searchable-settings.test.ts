import { expect, test, vi } from "vitest";
import { PluginSettingTab } from "obsidian";
import type { App, Plugin } from "obsidian";
import { SearchableTab, SettingsTree } from "../../src/searchable-settings";
import { t } from "../../src/lang/helpers";

vi.mock("obsidian", () => ({
	PluginSettingTab: class {},
	getLanguage: () => "zh",
	moment: { locale: () => "en" }
}));

test("the app language takes precedence over the regional locale", () => {
	expect(t("SETTING_IMG_CAPTION_SECTION")).toBe("图片标注");
});

test("indexes translated labels before rendering and routes edits through the owning binding", async () => {
	const settings = { nested: { name: "private-value" } };
	const save = vi.fn();
	const render = vi.fn();
	class Tab extends SearchableTab {
		display(): void {
			throw Error("indexing must not open the tab");
		}
		protected defineSettings(): SettingsTree {
			const tree = new SettingsTree(
				(k) => (k === "name" ? "名称" : k),
				(k) => (k === "name" ? "Name" : k)
			);
			const page = tree.page("formats");
			for (const id of ["one", "two"]) {
				const group = tree.group(page, id);
				group.field(
					"name",
					undefined,
					{ type: "text" },
					() => settings.nested.name,
					(value) => {
						settings.nested.name = value;
						save(id);
					},
					["Name", "alias"]
				);
				group.custom("custom", undefined, render);
			}
			return tree;
		}
	}
	const tab = new Tab({} as App, {} as Plugin);
	expect(tab.getSettingDefinitions()).toEqual([]);
	Object.assign(PluginSettingTab.prototype, {
		getSettingDefinitions: () => [],
		update: () => undefined,
		refreshDomState: () => undefined
	});
	const spec = JSON.stringify(tab.getSettingDefinitions());
	expect(spec).toContain("名称");
	expect(spec).toContain('["Name","alias"]');
	expect(spec).not.toContain("private-value");
	expect(tab.getControlValue("two/name")).toBe("private-value");
	await tab.setControlValue("two/name", "private-value");
	await tab.setControlValue("missing.path", "ignored");
	expect(save).not.toHaveBeenCalled();
	expect(render).not.toHaveBeenCalled();
	await tab.setControlValue("two/name", "edited");
	expect(save).toHaveBeenCalledTimes(1);
	expect(save).toHaveBeenCalledWith("two");
	expect(settings).toEqual({ nested: { name: "edited" } });
});

test("fluent row builders never become Obsidian teardown callbacks", () => {
	const tree = new SettingsTree(
		(key) => key,
		(key) => key
	);
	const fields = tree.group(tree.items, "group");
	fields.custom("selector", undefined, (row) => row);
	const group = tree.items[0];
	if (!("type" in group) || group.type !== "group") throw Error("missing group");
	const item = group.items[0];
	if (!("render" in item)) throw Error("missing renderer");
	expect(item.render({} as Parameters<typeof item.render>[0])).toBeUndefined();
});
