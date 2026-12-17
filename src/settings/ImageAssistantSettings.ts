import { t } from "../lang/helpers";
import en from "../lang/locale/en";
import { SettingsTree, SearchableTab } from "../searchable-settings";
import { App } from "obsidian";
import ImageConverterPlugin from "../main";
import { renderOCRSettingsSection } from "./OCRSettingsSection";

import { SettingsUIState } from "./types";
import {
	renderLocalProcessingSection,
	renderFolder,
	renderFilename,
	renderConversion,
	renderLink,
	renderEmbedResize
} from "./sections/LocalProcessingSection";
import { renderCloudSettingsSection } from "./sections/CloudSettingsSection";
import { renderAlignmentSettingsSection } from "./sections/AlignmentSettingsSection";
import { renderCaptionSettingsSection } from "./sections/CaptionSettingsSection";
import { renderCleanerSettingsSection } from "./sections/CleanerSettingsSection";
import { renderOtherSettingsSection } from "./sections/OtherSettingsSection";
import { renderDrawingSettingsSection } from "./sections/DrawingSettingsSection";

export class ImageConverterSettingTab extends SearchableTab {
	activeTab: "folder" | "filename" | "conversion" | "linkformat" | "resize" = "folder";
	settingsUIState: SettingsUIState;

	constructor(app: App, private plugin: ImageConverterPlugin) {
		super(app, plugin);
		this.settingsUIState = {
			pasteHandlingSectionCollapsed: false,
			drawingSectionCollapsed: false,
			nextAiSectionCollapsed: false,
			imageAlignmentSectionCollapsed: true,
			imageCaptionSectionCollapsed: true,
			cleanerSectionCollapsed: false,
			ocrSectionCollapsed: true,
			otherSectionCollapsed: false
		};
	}

	protected defineSettings(): SettingsTree {
		const tree = new SettingsTree(
			(key) => t(key as keyof typeof en),
			(key) => en[key as keyof typeof en]
		);
		const page = (key: keyof typeof en) => tree.group(tree.page(key), key);
		const args = [this.plugin, this.settingsUIState, () => this.refreshSettings()] as const;
		const paste = tree.page("SETTING_PASTE_MODE_HEADER");
		renderCloudSettingsSection(tree.group(paste, "paste"), ...args);
		if (this.plugin.settings.pasteHandling.mode === "local") {
			const context = {
				plugin: this.plugin,
				containerEl: this.containerEl,
				refreshDisplay: args[2],
				activeTab: this.activeTab,
				setActiveTab: (tab: typeof this.activeTab) => {
					this.activeTab = tab;
				}
			};
			for (const [key, render] of [
				["TAB_FOLDER", renderFolder],
				["TAB_FILENAME", renderFilename],
				["TAB_CONVERSION", renderConversion],
				["TAB_LINK_FORMAT", renderLink],
				["TAB_EMBED_SIZE", renderEmbedResize]
			] as const)
				render(tree.group(tree.page(key, paste), key), context);
		}
		renderDrawingSettingsSection(page("SETTING_DRAWING_SECTION"), ...args);
		renderAlignmentSettingsSection(page("SETTING_IMG_ALIGNMENT_SECTION"), ...args);
		renderCaptionSettingsSection(page("SETTING_IMG_CAPTION_SECTION"), ...args);
		renderCleanerSettingsSection(page("SETTING_CLEANER_SECTION"), ...args);
		renderOCRSettingsSection(page("SETTING_OCR_SECTION"), ...args);
		renderOtherSettingsSection(page("SETTING_OTHER_SECTION"), ...args);
		return tree;
	}

	display(): void {
		const { containerEl } = this;
		containerEl.empty();
		containerEl.addClass("image-assistant-settings-tab");

		// --- Paste Handling / Cloud Settings ---
		const pasteHandlingContent = renderCloudSettingsSection(
			containerEl,
			this.plugin,
			this.settingsUIState,
			() => this.display()
		);

		// --- Local processing settings (if local mode) ---
		renderLocalProcessingSection({
			plugin: this.plugin,
			containerEl: pasteHandlingContent as HTMLElement, // Render into the content wrapper so it collapses with the section
			refreshDisplay: () => this.display(),
			activeTab: this.activeTab,
			setActiveTab: (tab) => {
				this.activeTab = tab;
			}
		});

		// --- Drawing ---
		renderDrawingSettingsSection(containerEl, this.plugin, this.settingsUIState, () => this.display());

		// --- Image Alignment ---
		renderAlignmentSettingsSection(containerEl, this.plugin, this.settingsUIState, () => this.display());

		// --- Image Captions ---
		renderCaptionSettingsSection(containerEl, this.plugin, this.settingsUIState, () => this.display());

		// --- Unused File Cleaner ---
		renderCleanerSettingsSection(containerEl, this.plugin, this.settingsUIState, () => this.display());

		// --- OCR & LaTeX ---
		renderOCRSettingsSection(containerEl, this.plugin, this.settingsUIState, () => this.display());

		// --- Interaction / Other ---
		renderOtherSettingsSection(containerEl, this.plugin, this.settingsUIState, () => this.display());
	}

	onClose() {
		// Reset UI state
		this.settingsUIState = {
			pasteHandlingSectionCollapsed: false,
			drawingSectionCollapsed: false,
			nextAiSectionCollapsed: false,
			imageAlignmentSectionCollapsed: false,
			imageCaptionSectionCollapsed: false,
			cleanerSectionCollapsed: false,
			ocrSectionCollapsed: true,
			otherSectionCollapsed: false
		};
	}
}
