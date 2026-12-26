import { Setting, SecretComponent, type App, type SettingDefinition } from "obsidian";
import { SettingsTree, type Fields } from "../../../src/searchable-settings";
import { t } from "../../../src/lang/helpers";
import type ImageConverterPlugin from "../../../src/main";

// Invoke the production definitions and bindings, supplying only the host rendering in jsdom.
export function renderNative(container: HTMLElement, build: (fields: Fields) => void) {
    const label = (key: string) => t(key as Parameters<typeof t>[0]);
    const tree = new SettingsTree(label, label);
    build(tree.group(tree.items, "test"));
    const draw = (item: SettingDefinition) => {
        if (item.visible === false || typeof item.visible === "function" && !item.visible()) return;
        const row = new Setting(container).setName(String(item.name));
        if (item.desc) row.setDesc(String(item.desc));
        if ("render" in item && item.render) {
            item.render(row, undefined as never);
            return;
        }
        if (!("control" in item) || !item.control) return;
        const c = item.control;
        const binding = tree.bindings.get(c.key);
        if (!binding) throw new Error(c.key);
        const value = binding.read();
        const change = (next: unknown) => binding.write(next);
        switch (c.type) {
            case "secret": new SecretComponent({} as App, row.controlEl).setValue(String(value)).onChange(change); break;
            case "toggle": row.addToggle(t => t.setValue(Boolean(value)).onChange(change)); break;
            case "dropdown": row.addDropdown(d => d.addOptions(c.options).setValue(String(value)).onChange(change)); break;
            case "slider": row.addSlider(s => s.setLimits(c.min, c.max, c.step).setValue(Number(value)).onChange(change)); break;
            case "textarea": row.addTextArea(t => t.setPlaceholder(c.placeholder ?? "").setValue(String(value)).onChange(change)); break;
            case "number": row.addText(t => {
                t.inputEl.type = "number";
                t.setValue(String(value)).onChange(() => change(t.inputEl.valueAsNumber));
            }); break;
            case "folder":
            case "text": row.addText(t => t.setPlaceholder(c.placeholder ?? "").setValue(String(value)).onChange(change)); break;
            default: throw new Error("Unhandled SDK control: " + c.type);
        }
    };
    for (const group of tree.items) {
        if ("items" in group && group.type === "group") {
            if (group.heading) container.createEl("h3", { text: String(group.heading) });
            group.items?.forEach(draw);
        }
    }
    return tree;
}

export const renderSectionInHost = (
    build: (f: Fields, plugin: ImageConverterPlugin, refresh: () => void) => void
) => (container: HTMLElement, plugin: ImageConverterPlugin, refresh: () => void) =>
    renderNative(container, fields => build(fields, plugin, refresh));
