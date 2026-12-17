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
		rows(settingsContentWrapper).field(
			"SETTING_CLEANER_CONTEXT_DELETE",
			"SETTING_CLEANER_CONTEXT_DELETE_DESC",
			{ type: "toggle" },
			() => plugin.settings.cleanerSettings.enableDeleteContextMenu,
			async (value) => {
				plugin.settings.cleanerSettings.enableDeleteContextMenu = value;
				await plugin.saveSettings();
			}
		);
	}

	// Base Path
	rows(settingsContentWrapper).field(
		"SETTING_CLEANER_BASE_PATH",
		"SETTING_CLEANER_BASE_PATH_DESC",
		{ type: "text", placeholder: "attachments" },
		() => plugin.settings.cleanerSettings.basePath,
		async (value) => {
			plugin.settings.cleanerSettings.basePath = value;
			await plugin.saveSettings();
		}
	);

	rows(settingsContentWrapper).field(
		"SETTING_CLEANER_FILE_TYPES",
		"SETTING_CLEANER_FILE_TYPES_DESC",
		{ type: "text", placeholder: "jpg,jpeg,png,webp,pdf" },
		() => plugin.settings.cleanerSettings.fileTypes,
		async (value) => {
			plugin.settings.cleanerSettings.fileTypes = value;
			await plugin.saveSettings();
		}
	);

	// Trash Mode
	rows(settingsContentWrapper).field(
		"SETTING_CLEANER_TRASH_MODE",
		"SETTING_CLEANER_TRASH_MODE_DESC",
		{
			type: "dropdown",
			options: {
				"follow-obsidian": t("SETTING_CLEANER_TRASH_FOLLOW_OBSIDIAN"),
				obsidian: t("SETTING_CLEANER_TRASH_OBSIDIAN"),
				system: t("SETTING_CLEANER_TRASH_SYSTEM"),
				custom: t("SETTING_CLEANER_TRASH_CUSTOM")
			}
		},
		() => plugin.settings.cleanerSettings.trashMode,
		async (rawValue) => {
			const value = rawValue as "follow-obsidian" | "system" | "obsidian" | "custom";
			plugin.settings.cleanerSettings.trashMode = value;
			await plugin.saveSettings();
			refreshDisplay();
		}
	);

	if (plugin.settings.cleanerSettings.trashMode === "custom") {
		rows(settingsContentWrapper).field(
			"SETTING_CLEANER_CUSTOM_PATH",
			"SETTING_CLEANER_CUSTOM_PATH_DESC",
			{ type: "text", placeholder: ".trash" },
			() => plugin.settings.cleanerSettings.customTrashPath,
			async (value) => {
				plugin.settings.cleanerSettings.customTrashPath = value;
				await plugin.saveSettings();
			}
		);
	}
}
