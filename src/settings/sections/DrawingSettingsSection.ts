import { observe } from "../../utils/settings/lifecycle";
import { settingsOf } from "../../utils/settings/fields";
import { type Target } from "../../setting-rows";
import type ImageConverterPlugin from "../../main";
import { renderDrawioSettingsSection } from "../../drawing/drawio/DrawioSettingsSection";
import { renderExcalidrawSettingsSection } from "../../drawing/excalidraw/ExcalidrawSettingsSection";
import { t } from "../../lang/helpers";
import { createCollapsibleSettingsSection } from "../components/CollapsibleSettingsSection";
import type { DrawingProvider, SettingsUIState } from "../types";

export function renderDrawingSettingsSection(
	containerEl: Target,
	plugin: ImageConverterPlugin,
	state: SettingsUIState,
	refreshDisplay: () => void
): void {
	const settings = settingsOf(plugin);
	const onChange = async (value: DrawingProvider) => {
		const isCurrent = settings.beginEdit("drawing.provider");
		await settings.write("drawing.provider", value);
		if (!isCurrent() || plugin.settings.drawing.provider !== value) return;
		if (value === "disabled") await plugin.drawingModule.disable();
		if (isCurrent()) refreshDisplay();
	};
	let contentEl: Target;
	if ("field" in containerEl) {
		contentEl = containerEl;
		containerEl.field(
			"SETTING_DRAWING_SECTION",
			undefined,
			{
				type: "dropdown",
				options: {
					disabled: t("SETTING_DRAWING_DISABLED"),
					drawio: t("SETTING_DRAWING_DRAWIO"),
					excalidraw: t("SETTING_DRAWING_EXCALIDRAW")
				}
			},
			() => plugin.settings.drawing.provider,
			onChange,
			["draw.io", "Excalidraw", "Next AI"]
		);
	} else {
		const { header, contentEl: legacyContent } = createCollapsibleSettingsSection(containerEl, {
			title: t("SETTING_DRAWING_SECTION"),
			sectionClass: "image-assistant-drawing-settings-section",
			isCollapsed: () => state.drawingSectionCollapsed,
			setCollapsed: (collapsed) => {
				state.drawingSectionCollapsed = collapsed;
			}
		});
		contentEl = legacyContent;
		header.addDropdown((dropdown) =>
			dropdown
				.addOption("disabled", t("SETTING_DRAWING_DISABLED"))
				.addOption("drawio", t("SETTING_DRAWING_DRAWIO"))
				.addOption("excalidraw", t("SETTING_DRAWING_EXCALIDRAW"))
				.setValue(plugin.settings.drawing.provider)
				.onChange(observe(onChange))
		);
	}
	if (plugin.settings.drawing.provider === "drawio") {
		renderDrawioSettingsSection(contentEl, plugin, state, refreshDisplay);
	} else if (plugin.settings.drawing.provider === "excalidraw") {
		renderExcalidrawSettingsSection(contentEl, plugin, refreshDisplay);
	}
}
