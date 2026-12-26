import { fieldsFor, settingsOf } from "../../utils/settings/fields";
import type { Fields } from "../../searchable-settings";
import ImageConverterPlugin from "../../main";

export function renderOtherSettingsSection(
	containerEl: Fields,
	plugin: ImageConverterPlugin,
	refreshDisplay: () => void
): void {
	const settingsContentWrapper = containerEl;
	settingsContentWrapper.field(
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
	fieldsFor(settingsContentWrapper, settingsOf(plugin)).field({
		name: "SETTING_CODE_BLOCK_IMAGE_LINK_INDEXING_NAME",
		desc: "SETTING_CODE_BLOCK_IMAGE_LINK_INDEXING_DESC",
		control: { type: "toggle" },
		path: "global.codeBlockImageLinkIndexing"
	});

	fieldsFor(settingsContentWrapper, settingsOf(plugin)).field({
		name: "SETTING_SHOW_NOTIFICATION_NAME",
		desc: "SETTING_SHOW_NOTIFICATION_DESC",
		control: { type: "toggle" },
		path: "global.showSpaceSavedNotification"
	});

	fieldsFor(settingsContentWrapper, settingsOf(plugin)).field({
		name: "SETTING_CONCURRENCY_NAME",
		desc: "SETTING_CONCURRENCY_DESC",
		control: { type: "slider", min: 1, max: 10, step: 1 },
		path: "global.batchConcurrency",
		onChanged: value => plugin.updateConcurrentQueue(value)
	});

	fieldsFor(settingsContentWrapper, settingsOf(plugin)).field({
		name: "SETTING_REVERT_IF_LARGER_NAME",
		desc: "SETTING_REVERT_IF_LARGER_DESC",
		control: { type: "toggle" },
		path: "localProcessing.conversion.allowLargerFiles",
		fromStorage: value => !value,
		toStorage: value => !value
	});
}
