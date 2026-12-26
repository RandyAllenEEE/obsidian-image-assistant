import { fieldsFor, settingsOf } from "../../utils/settings/fields";
import type { Fields } from "../../searchable-settings";
import ImageConverterPlugin from "../../main";
import { t } from "../../lang/helpers";

export function renderCleanerSettingsSection(
	containerEl: Fields,
	plugin: ImageConverterPlugin,
	refreshDisplay: () => void
): void {
	const onChange = async (value: boolean) => {
		plugin.settings.cleanerSettings.enabled = value;
		await plugin.saveSettings();
		refreshDisplay();
	};
	const settingsContentWrapper = containerEl;
	containerEl.field(
		"SETTING_CLEANER_SECTION",
		undefined,
		{ type: "toggle" },
		() => plugin.settings.cleanerSettings.enabled,
		onChange,
		["trash", t("SETTING_CLEANER_TRASH_MODE")]
	);

	if (!plugin.settings.cleanerSettings.enabled) return;

	if (plugin.settings.global.enableContextMenu) {
		fieldsFor(settingsContentWrapper, settingsOf(plugin)).field({
			name: "SETTING_CLEANER_CONTEXT_DELETE",
			desc: "SETTING_CLEANER_CONTEXT_DELETE_DESC",
			control: { type: "toggle" },
			path: "cleanerSettings.enableDeleteContextMenu"
		});
	}

	// Base Path
	fieldsFor(settingsContentWrapper, settingsOf(plugin)).field({
		name: "SETTING_CLEANER_BASE_PATH",
		desc: "SETTING_CLEANER_BASE_PATH_DESC",
		control: { type: "folder", placeholder: "attachments" },
		path: "cleanerSettings.basePath"
	});

	fieldsFor(settingsContentWrapper, settingsOf(plugin)).field({
		name: "SETTING_CLEANER_FILE_TYPES",
		desc: "SETTING_CLEANER_FILE_TYPES_DESC",
		control: { type: "text", placeholder: "jpg,jpeg,png,webp,pdf" },
		path: "cleanerSettings.fileTypes"
	});

	// Trash Mode
	fieldsFor(settingsContentWrapper, settingsOf(plugin)).field({
		name: "SETTING_CLEANER_TRASH_MODE",
		desc: "SETTING_CLEANER_TRASH_MODE_DESC",
		control: {
			type: "dropdown",
			options: {
				"follow-obsidian": t("SETTING_CLEANER_TRASH_FOLLOW_OBSIDIAN"),
				obsidian: t("SETTING_CLEANER_TRASH_OBSIDIAN"),
				system: t("SETTING_CLEANER_TRASH_SYSTEM"),
				custom: t("SETTING_CLEANER_TRASH_CUSTOM")
			}
		},
		path: "cleanerSettings.trashMode",
		refresh: refreshDisplay
	});

	if (plugin.settings.cleanerSettings.trashMode === "custom") {
		fieldsFor(settingsContentWrapper, settingsOf(plugin)).field({
			name: "SETTING_CLEANER_CUSTOM_PATH",
			desc: "SETTING_CLEANER_CUSTOM_PATH_DESC",
			control: { type: "folder", placeholder: ".trash" },
			path: "cleanerSettings.customTrashPath"
		});
	}
}
