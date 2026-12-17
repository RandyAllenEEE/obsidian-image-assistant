import { handleChange } from "./utils/settings/lifecycle";
import { Setting } from "obsidian";
import type { Control, Value, Fields } from "./searchable-settings";
import { t } from "./lang/helpers";

export type Target = HTMLElement | Fields;

// Legacy tabs consume the same labels, getters and change handlers at display time.
export function rows(target: Target) {
	if ("field" in target) return target;
	const translate = (key: string) => t(key as Parameters<typeof t>[0]);
	const custom = (key: string, desc: string | undefined, render: (row: Setting) => void) => {
		const row = new Setting(target).setName(translate(key));
		if (desc) row.setDesc(translate(desc));
		render(row);
	};
	return {
		custom,
		field<C extends Control>(
			key: string,
			desc: string | undefined,
			control: C,
			read: () => Value<C>,
			write: (value: Value<C>) => unknown
		) {
			custom(key, desc, (row) => {
				const change = (v: string | boolean | number) => {
					handleChange(() => write(v as Value<C>));
				};
				switch (control.type) {
					case "toggle":
						row.addToggle((c) => c.setValue(Boolean(read())).onChange(change));
						break;
					case "slider":
						row.addSlider((c) =>
							c
								.setLimits(control.min, control.max, control.step)
								.setValue(Number(read()))
								.setDynamicTooltip()
								.onChange(change)
						);
						break;
					case "dropdown":
						row.addDropdown((c) =>
							c.addOptions(control.options).setValue(String(read())).onChange(change)
						);
						break;
					case "textarea":
						row.addTextArea((c) =>
							c
								.setPlaceholder(control.placeholder ?? "")
								.setValue(String(read()))
								.onChange(change)
						);
						break;
					case "number":
						row.addText((c) => c.setValue(String(read())).onChange((value) => change(Number(value))));
						break;
					case "text":
						row.addText((c) =>
							c
								.setPlaceholder(control.placeholder ?? "")
								.setValue(String(read()))
								.onChange(change)
						);
						break;
				}
			});
		}
	};
}
