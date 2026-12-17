import { fieldsFor, settingsOf } from "../../utils/settings/fields";
import { rows, type Target } from "../../setting-rows";
import type ImageConverterPlugin from "../../main";
import { t } from "../../lang/helpers";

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
	fieldsFor(rows(contentEl), settingsOf(plugin)).field({
		name: "SETTING_EXCALIDRAW_MANAGE_FILE_LOCATION",
		desc: "SETTING_EXCALIDRAW_MANAGE_FILE_LOCATION_DESC",
		control: { type: "toggle" },
		path: "drawing.excalidraw.manageCreatedFileLocation"
	});
	fieldsFor(rows(contentEl), settingsOf(plugin)).field({
		name: "SETTING_EXCALIDRAW_EMBED_MODE",
		desc: "SETTING_EXCALIDRAW_EMBED_MODE_DESC",
		control: {
			type: "dropdown",
			options: {
				source: t("SETTING_EXCALIDRAW_EMBED_SOURCE"),
				"auto-export-preview": t("SETTING_EXCALIDRAW_EMBED_PREVIEW")
			}
		},
		path: "drawing.excalidraw.embedMode"
	});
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
