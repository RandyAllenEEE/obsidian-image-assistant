import { rows, type Target } from "../../setting-rows";
import { createSettingsList } from "../settings-list";
import { Setting, setIcon } from "obsidian";
import ImageConverterPlugin from "../../main";
import { t } from "../../lang/helpers";
import { SettingsUIState } from "../types";

export function renderOtherSettingsSection(
	containerEl: Target,
	plugin: ImageConverterPlugin,
	settingsUIState: SettingsUIState,
	refreshDisplay: () => void
): void {
	let settingsContentWrapper: Target;
	if ("field" in containerEl) settingsContentWrapper = containerEl;
	else {
		const otherSection = createSettingsList(containerEl).createDiv("image-converter-settings-section");
		otherSection.addClass("other-settings-section");

		const legacyBody = otherSection.createDiv("settings-section-content");

		settingsContentWrapper = legacyBody;

		// --- Collapsible Header ---
		const headerSetting = new Setting(otherSection).setName(t("SETTING_OTHER_SECTION")).setHeading();

		// Move header to top
		otherSection.prepend(headerSetting.settingEl);

		// Style the header
		headerSetting.settingEl.addClass("settings-section-header", "assistant-settings-section-header");
		headerSetting.settingEl.style.cursor = "pointer";

		// Add Chevron Icon
		const chevronContainer = headerSetting.nameEl.createSpan("settings-chevron-container");
		chevronContainer.style.marginRight = "8px";
		const chevronIcon = chevronContainer.createDiv();
		// Prepend chevron
		headerSetting.nameEl.prepend(chevronContainer);

		// Function to update chevron state
		const updateChevron = () => {
			if (settingsUIState.otherSectionCollapsed) {
				setIcon(chevronIcon, "chevron-right");
				legacyBody.style.display = "none";
			} else {
				setIcon(chevronIcon, "chevron-down");
				legacyBody.style.display = "block";
			}
		};

		// Initial State
		updateChevron();

		// Click handler for collapse/expand
		headerSetting.settingEl.onclick = () => {
			settingsUIState.otherSectionCollapsed = !settingsUIState.otherSectionCollapsed;
			updateChevron();
		};
	}
	rows(settingsContentWrapper).field(
		"SETTING_ENABLE_CONTEXT_MENU_NAME",
		"SETTING_ENABLE_CONTEXT_MENU_DESC",
		{ type: "toggle" },
		() => plugin.settings.global.enableContextMenu,
		async (value) => {
			plugin.setContextMenuEnabled(value);
			await plugin.saveSettings();
			refreshDisplay();
		}
	);

	// Rendered callouts and Admonition blocks are always indexed; this toggle
	// controls only source-only fenced code blocks.
	rows(settingsContentWrapper).field(
		"SETTING_CODE_BLOCK_IMAGE_LINK_INDEXING_NAME",
		"SETTING_CODE_BLOCK_IMAGE_LINK_INDEXING_DESC",
		{ type: "toggle" },
		() => plugin.settings.global.codeBlockImageLinkIndexing,
		async (value) => {
			plugin.settings.global.codeBlockImageLinkIndexing = value;
			await plugin.saveSettings();
		}
	);

	rows(settingsContentWrapper).field(
		"SETTING_SHOW_NOTIFICATION_NAME",
		"SETTING_SHOW_NOTIFICATION_DESC",
		{ type: "toggle" },
		() => plugin.settings.global.showSpaceSavedNotification,
		async (value) => {
			plugin.settings.global.showSpaceSavedNotification = value;
			await plugin.saveSettings();
		}
	);

	rows(settingsContentWrapper).field(
		"SETTING_CONCURRENCY_NAME",
		"SETTING_CONCURRENCY_DESC",
		{ type: "slider", min: 1, max: 10, step: 1 },
		() => plugin.settings.global.batchConcurrency,
		async (value) => {
			plugin.settings.global.batchConcurrency = value;
			plugin.updateConcurrentQueue(value);
			await plugin.saveSettings();
		}
	);

	rows(settingsContentWrapper).field(
		"SETTING_REVERT_IF_LARGER_NAME",
		"SETTING_REVERT_IF_LARGER_DESC",
		{ type: "toggle" },
		() => !plugin.settings.localProcessing.conversion.allowLargerFiles,
		async (value) => {
			plugin.settings.localProcessing.conversion.allowLargerFiles = !value;
			await plugin.saveSettings();
		}
	);
}
