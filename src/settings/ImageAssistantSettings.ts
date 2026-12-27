import { t } from "../lang/helpers";
import en from "../lang/locale/en";
import { SettingsTree, SearchableTab } from "../searchable-settings";
import type { App, Plugin } from "obsidian";
import ImageConverterPlugin from "../main";
import { renderOCRSettingsSection } from "./OCRSettingsSection";

import {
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

/** The installed plugins list reads the in-memory manifest separately from the settings tab. */
export function localizePluginListing(plugin: Plugin): void {
	const { manifest } = plugin;
	const name = t("PLUGIN_NAME");
	if (name === en.PLUGIN_NAME || Object.isFrozen(manifest)) return;

	const description = t("PLUGIN_DESCRIPTION");
	const originalName = manifest.name;
	const originalDescription = manifest.description;
	manifest.name = name;
	manifest.description = description;
	plugin.register(() => {
		if (manifest.name === name) manifest.name = originalName;
		if (manifest.description === description) manifest.description = originalDescription;
	});
}

export class ImageConverterSettingTab extends SearchableTab {
	// Obsidian reads this label when registering the tab for its sidebar and search.
	name = t("PLUGIN_NAME");

	constructor(app: App, private plugin: ImageConverterPlugin) {
		super(app, plugin);
	}

	protected defineSettings(): SettingsTree {
		const tree = new SettingsTree(
			(key) => t(key as keyof typeof en),
			(key) => en[key as keyof typeof en]
		);
		const page = (key: keyof typeof en) => tree.group(tree.page(key), key);
		const args = [this.plugin, () => this.refreshSettings()] as const;
		const paste = tree.page("SETTING_PASTE_MODE_HEADER");
		renderCloudSettingsSection(tree.group(paste, "paste"), ...args);
		if (this.plugin.settings.pasteHandling.mode === "local") {
			const context = { plugin: this.plugin, refreshDisplay: args[1] };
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

}
