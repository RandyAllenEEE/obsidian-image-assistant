import { settingsOf } from "../../utils/settings/fields";
import type { Fields } from "../../searchable-settings";
import type ImageConverterPlugin from "../../main";
import { renderDrawioSettingsSection } from "../../drawing/drawio/DrawioSettingsSection";
import { renderExcalidrawSettingsSection } from "../../drawing/excalidraw/ExcalidrawSettingsSection";
import { t } from "../../lang/helpers";
import type { DrawingProvider } from "../types";

export function renderDrawingSettingsSection(
	containerEl: Fields,
	plugin: ImageConverterPlugin,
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
	const contentEl = containerEl;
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
	if (plugin.settings.drawing.provider === "drawio") {
		renderDrawioSettingsSection(contentEl, plugin, refreshDisplay);
	} else if (plugin.settings.drawing.provider === "excalidraw") {
		renderExcalidrawSettingsSection(contentEl, plugin, refreshDisplay);
	}
}
