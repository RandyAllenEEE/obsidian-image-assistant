import { rows, type Target } from "../../setting-rows";
import { createSettingsList } from "../settings-list";
import { Setting, setIcon, Notice } from "obsidian";
import ImageConverterPlugin from "../../main";
import { t } from "../../lang/helpers";
import { SettingsUIState } from "../types";

export function renderAlignmentSettingsSection(
	containerEl: Target,
	plugin: ImageConverterPlugin,
	settingsUIState: SettingsUIState,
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
	let settingsContentWrapper: Target;
	if ("field" in containerEl) {
		settingsContentWrapper = containerEl;
		containerEl.field(
			"SETTING_IMG_ALIGNMENT_SECTION",
			undefined,
			{ type: "toggle" },
			() => plugin.settings.alignment.enabled,
			onChange,
			["image alignment", t("SETTING_DEFAULT_ALIGN")]
		);
	} else {
		const imageAlignmentSection = createSettingsList(containerEl).createDiv(
			"image-converter-settings-section"
		);
		// Add marker class for potential CSS styling
		// imageAlignmentSection.addClass("image-alignment-settings-section");

		// Wrapper for child settings to support collapsing
		const legacyBody = imageAlignmentSection.createDiv("settings-section-content");
		settingsContentWrapper = legacyBody;

		// --- Header Setting ---
		const headerSetting = new Setting(imageAlignmentSection)
			.setName(t("SETTING_IMG_ALIGNMENT_SECTION"))
			.setHeading()
			.addToggle((toggle) => toggle.setValue(plugin.settings.alignment.enabled).onChange(onChange));

		// Move header to top (Setting appends to container by default, we want it before content)
		imageAlignmentSection.prepend(headerSetting.settingEl);

		// Style the header
		headerSetting.settingEl.addClass("settings-section-header", "assistant-settings-section-header");
		headerSetting.settingEl.style.cursor = "pointer";
		headerSetting.settingEl.style.alignItems = "center"; // Force vertical center alignment

		// Add Chevron Icon
		const chevronContainer = headerSetting.nameEl.createSpan("settings-chevron-container");
		chevronContainer.style.marginRight = "8px";
		const chevronIcon = chevronContainer.createDiv();
		// Prepend chevron to name so it appears first
		headerSetting.nameEl.prepend(chevronContainer);

		// Function to update chevron state
		const updateChevron = () => {
			if (settingsUIState.imageAlignmentSectionCollapsed) {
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
		headerSetting.settingEl.onclick = (e) => {
			// Prevent collapse when clicking the toggle
			if ((e.target as HTMLElement).closest(".checkbox-container")) return;

			settingsUIState.imageAlignmentSectionCollapsed = !settingsUIState.imageAlignmentSectionCollapsed;
			updateChevron();
		};

		// --- Content Settings ---
	}
	if (plugin.settings.alignment.enabled) {
		// --- Default Alignment Setting ---
		rows(settingsContentWrapper).field(
			"SETTING_DEFAULT_ALIGN",
			"SETTING_DEFAULT_ALIGN_DESC",
			{
				type: "dropdown",
				options: { left: t("ALIGN_LEFT"), center: t("ALIGN_CENTER"), right: t("ALIGN_RIGHT") }
			},
			() => plugin.settings.alignment.default,
			async (rawValue) => {
				const value = rawValue as "left" | "center" | "right";
				plugin.settings.alignment.default = value;
				await plugin.saveSettings();
				// Refresh images if possible
				if (plugin.imageStateManager) {
					plugin.imageStateManager.refreshAllImages();
				}
				plugin.imageCaption?.refreshAllViews();
			}
		);

		// --- Enable Wrap in Edit Mode Setting ---
		rows(settingsContentWrapper).field(
			"SETTING_ENABLE_WRAP_IN_EDIT",
			"SETTING_ENABLE_WRAP_IN_EDIT_DESC",
			{ type: "toggle" },
			() => plugin.settings.alignment.enableEditModeWrap,
			async (value) => {
				plugin.settings.alignment.enableEditModeWrap = value;
				await plugin.saveSettings();
				plugin.imageStateManager?.refreshAllImages();
				plugin.imageCaption?.refreshAllViews();
			}
		);
	} else {
		// If disabled, maybe show a small message or just nothing?
		// keeping empty for cleaner look, valid behavior.
		if (!("field" in settingsContentWrapper)) settingsContentWrapper.empty();
	}
}
