import { rows, type Target } from "../../setting-rows";
import type ImageConverterPlugin from "../../main";
import { t } from "../../lang/helpers";
import type { ExcalidrawEmbedMode } from "../../settings/types";

export function renderExcalidrawSettingsSection(
	contentEl: Target,
	plugin: ImageConverterPlugin,
	refreshDisplay: () => void
): void {
	const capabilities = plugin.drawingModule.getExcalidrawCapabilities();
	rows(contentEl).custom("SETTING_EXCALIDRAW_STATUS", statusDescriptionKey(capabilities.reason), (row) => {
		row.addButton((button) =>
			button.setButtonText(t("SETTING_EXCALIDRAW_REDETECT")).onClick(() => refreshDisplay())
		);
	});
	rows(contentEl).custom("SETTING_EXCALIDRAW_CAPABILITIES", undefined, (row) => {
		row.setDesc(
			t("SETTING_EXCALIDRAW_CAPABILITIES_DESC", [
				yesNo(capabilities.canCreate),
				yesNo(capabilities.canRecognize),
				yesNo(capabilities.canListTemplates),
				yesNo(capabilities.canCreateSvgPreview)
			])
		);
	});
	rows(contentEl).field(
		"SETTING_EXCALIDRAW_MANAGE_FILE_LOCATION",
		"SETTING_EXCALIDRAW_MANAGE_FILE_LOCATION_DESC",
		{ type: "toggle" },
		() => plugin.settings.drawing.excalidraw.manageCreatedFileLocation,
		async (value) => {
			plugin.settings.drawing.excalidraw.manageCreatedFileLocation = value;
			await plugin.saveSettings();
		}
	);
	rows(contentEl).field(
		"SETTING_EXCALIDRAW_EMBED_MODE",
		"SETTING_EXCALIDRAW_EMBED_MODE_DESC",
		{
			type: "dropdown",
			options: {
				source: t("SETTING_EXCALIDRAW_EMBED_SOURCE"),
				"auto-export-preview": t("SETTING_EXCALIDRAW_EMBED_PREVIEW")
			}
		},
		() => plugin.settings.drawing.excalidraw.embedMode,
		async (value) => {
			plugin.settings.drawing.excalidraw.embedMode =
				value === "auto-export-preview" ? "auto-export-preview" : ("source" as ExcalidrawEmbedMode);
			await plugin.saveSettings();
		}
	);
	if ("field" in contentEl) contentEl.custom("SETTING_EXCALIDRAW_OWNERSHIP_NOTICE", undefined, () => {});
	else
		contentEl.createDiv({
			cls: "image-assistant-drawing-setting-warning",
			text: t("SETTING_EXCALIDRAW_OWNERSHIP_NOTICE")
		});
}

function statusDescriptionKey(
	reason: ReturnType<ImageConverterPlugin["drawingModule"]["getExcalidrawCapabilities"]>["reason"]
): Parameters<typeof t>[0] {
	if (reason === "ready") return "SETTING_EXCALIDRAW_STATUS_READY";
	if (reason === "outdated") return "SETTING_EXCALIDRAW_STATUS_OUTDATED";
	if (reason === "initializing") return "SETTING_EXCALIDRAW_STATUS_INITIALIZING";
	if (reason === "invalid-api") return "SETTING_EXCALIDRAW_STATUS_INVALID";
	return "SETTING_EXCALIDRAW_STATUS_MISSING";
}

function yesNo(value: boolean): string {
	return t(value ? "SETTING_EXCALIDRAW_CAPABILITY_YES" : "SETTING_EXCALIDRAW_CAPABILITY_NO");
}
