import { fieldsFor, settingsOf } from "../../utils/settings/fields";
import type { Fields } from "../../searchable-settings";
import { Notice } from "obsidian";
import ImageConverterPlugin from "../../main";
import { t } from "../../lang/helpers";

export function renderAlignmentSettingsSection(
	containerEl: Fields,
	plugin: ImageConverterPlugin,
	refreshDisplay: () => void
): void {
	// --- Image Alignment Settings Section ---
	const onChange = async (value: boolean) => {
		plugin.settings.alignment.enabled = value;
		await plugin.saveSettings();
		plugin.imageStateManager?.refreshAllImages();
		plugin.imageCaption?.refreshAllViews();
		// Force refresh to update child settings visibility
		refreshDisplay();

		if (!value) {
			new Notice(t("NOTICE_IMAGE_ALIGNMENT_DISABLED"), 2000);
		}
	};
	const settingsContentWrapper = containerEl;
	containerEl.field(
		"SETTING_IMG_ALIGNMENT_SECTION",
		undefined,
		{ type: "toggle" },
		() => plugin.settings.alignment.enabled,
		onChange,
		["image alignment", t("SETTING_DEFAULT_ALIGN")]
	);
	if (plugin.settings.alignment.enabled) {
		// --- Default Alignment Setting ---
		fieldsFor(settingsContentWrapper, settingsOf(plugin)).field({
			name: "SETTING_DEFAULT_ALIGN",
			desc: "SETTING_DEFAULT_ALIGN_DESC",
			control: {
				type: "dropdown",
				options: { left: t("ALIGN_LEFT"), center: t("ALIGN_CENTER"), right: t("ALIGN_RIGHT") }
			},
			path: "alignment.default",
			onChanged: () => {
				plugin.imageStateManager?.refreshAllImages();
				plugin.imageCaption?.refreshAllViews();
			}
		});

		// --- Enable Wrap in Edit Mode Setting ---
		fieldsFor(settingsContentWrapper, settingsOf(plugin)).field({
			name: "SETTING_ENABLE_WRAP_IN_EDIT",
			desc: "SETTING_ENABLE_WRAP_IN_EDIT_DESC",
			control: { type: "toggle" },
			path: "alignment.enableEditModeWrap",
			onChanged: () => {
				plugin.imageStateManager?.refreshAllImages();
				plugin.imageCaption?.refreshAllViews();
			}
		});
	}
}
