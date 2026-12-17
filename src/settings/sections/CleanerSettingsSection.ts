import { fieldsFor, settingsOf } from "../../utils/settings/fields";
import { rows, type Target } from "../../setting-rows";
import ImageConverterPlugin from "../../main";
import { t } from "../../lang/helpers";
import { SettingsUIState } from "../types";
import { createCollapsibleSettingsSection } from "../components/CollapsibleSettingsSection";

export function renderCleanerSettingsSection(
	containerEl: Target,
	plugin: ImageConverterPlugin,
	settingsUIState: SettingsUIState,
	refreshDisplay: () => void
): void {
	const onChange = async (value: boolean) => {
		plugin.settings.cleanerSettings.enabled = value;
		await plugin.saveSettings();
		refreshDisplay();
	};
	let settingsContentWrapper: Target;
	if ("field" in containerEl) {
		settingsContentWrapper = containerEl;
		containerEl.field(
			"SETTING_CLEANER_SECTION",
			undefined,
			{ type: "toggle" },
			() => plugin.settings.cleanerSettings.enabled,
			onChange,
			["trash", t("SETTING_CLEANER_TRASH_MODE")]
		);
	} else {
		const { header: headerSetting, contentEl: legacyContent } = createCollapsibleSettingsSection(containerEl, {
			title: t("SETTING_CLEANER_SECTION"),
			sectionClass: "unused-file-cleaner-settings-section",
			isCollapsed: () => settingsUIState.cleanerSectionCollapsed,
			setCollapsed: (collapsed) => {
				settingsUIState.cleanerSectionCollapsed = collapsed;
			}
		});
		settingsContentWrapper = legacyContent;
		headerSetting.addToggle((toggle) =>
			toggle.setValue(plugin.settings.cleanerSettings.enabled).onChange(onChange)
		);
	}

	if (!plugin.settings.cleanerSettings.enabled) return;

	if (plugin.settings.global.enableContextMenu) {
		fieldsFor(rows(settingsContentWrapper), settingsOf(plugin)).field({
			name: "SETTING_CLEANER_CONTEXT_DELETE",
			desc: "SETTING_CLEANER_CONTEXT_DELETE_DESC",
			control: { type: "toggle" },
			path: "cleanerSettings.enableDeleteContextMenu"
		});
	}

	// Base Path
	fieldsFor(rows(settingsContentWrapper), settingsOf(plugin)).field({
		name: "SETTING_CLEANER_BASE_PATH",
		desc: "SETTING_CLEANER_BASE_PATH_DESC",
		control: { type: "text", placeholder: "attachments" },
		path: "cleanerSettings.basePath"
	});

	fieldsFor(rows(settingsContentWrapper), settingsOf(plugin)).field({
		name: "SETTING_CLEANER_FILE_TYPES",
		desc: "SETTING_CLEANER_FILE_TYPES_DESC",
		control: { type: "text", placeholder: "jpg,jpeg,png,webp,pdf" },
		path: "cleanerSettings.fileTypes"
	});

	// Trash Mode
	fieldsFor(rows(settingsContentWrapper), settingsOf(plugin)).field({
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
		fieldsFor(rows(settingsContentWrapper), settingsOf(plugin)).field({
			name: "SETTING_CLEANER_CUSTOM_PATH",
			desc: "SETTING_CLEANER_CUSTOM_PATH_DESC",
			control: { type: "text", placeholder: ".trash" },
			path: "cleanerSettings.customTrashPath"
		});
	}
}
