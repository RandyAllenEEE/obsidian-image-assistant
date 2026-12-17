import { rows, type Target } from "../../setting-rows";
import { createSettingsList } from "../settings-list";
import { Notice, Setting, setIcon } from "obsidian";
import ImageConverterPlugin from "../../main";
import { t } from "../../lang/helpers";
import { PasteHandlingMode, SettingsUIState } from "../types";

export function renderCloudSettingsSection(
	containerEl: Target,
	plugin: ImageConverterPlugin,
	settingsUIState: SettingsUIState,
	refreshDisplay: () => void
): Target {
	const onChange = async (value: PasteHandlingMode) => {
		plugin.settings.pasteHandling.mode = value;
		await plugin.saveSettings();
		refreshDisplay(); // Re-render to show/hide cloud settings
	};
	let contentWrapper: Target;
	if ("field" in containerEl) {
		contentWrapper = containerEl;
		containerEl.field(
			"SETTING_PASTE_MODE_HEADER",
			undefined,
			{
				type: "dropdown",
				options: {
					local: t("SETTING_PASTE_MODE_LOCAL"),
					cloud: t("SETTING_PASTE_MODE_CLOUD"),
					disabled: t("SETTING_PASTE_MODE_DISABLED")
				}
			},
			() => plugin.settings.pasteHandling.mode,
			onChange,
			["PicGo", "PicList", "AVIF", "FFmpeg", t("TAB_CONVERSION")]
		);
	} else {
		// --- Paste Handling Settings Section ---
		const pasteHandlingSection = createSettingsList(containerEl).createDiv("image-converter-settings-section");
		pasteHandlingSection.addClass("paste-handling-settings-section");

		// Add Section Header with Dropdown
		const header = new Setting(pasteHandlingSection)
			.setName(t("SETTING_PASTE_MODE_HEADER") || "Image Processing")
			.setHeading()
			.addDropdown((dropdown) =>
				dropdown
					.addOption("local", t("SETTING_PASTE_MODE_LOCAL"))
					.addOption("cloud", t("SETTING_PASTE_MODE_CLOUD"))
					.addOption("disabled", t("SETTING_PASTE_MODE_DISABLED"))
					.setValue(plugin.settings.pasteHandling.mode)
					.onChange(onChange)
			);
		header.settingEl.addClass("settings-section-header", "assistant-settings-section-header");
		header.settingEl.style.cursor = "pointer";

		// Add Chevron Icon
		const chevronContainer = header.nameEl.createSpan("settings-chevron-container");
		chevronContainer.style.marginRight = "8px";
		const chevronIcon = chevronContainer.createDiv();
		// Prepend chevron
		header.nameEl.prepend(chevronContainer);

		// Content Wrapper
		const legacyBody = pasteHandlingSection.createDiv("settings-section-content");
		contentWrapper = legacyBody;

		// Function to update chevron state
		const updateChevron = () => {
			if (settingsUIState.pasteHandlingSectionCollapsed) {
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
		header.settingEl.onclick = (e) => {
			// Prevent collapse when clicking the dropdown
			if ((e.target as HTMLElement).closest(".dropdown")) return;

			settingsUIState.pasteHandlingSectionCollapsed = !settingsUIState.pasteHandlingSectionCollapsed;
			updateChevron();
		};
	}
	if (plugin.settings.pasteHandling.mode !== "disabled") {
		rows(contentWrapper).field(
			"SETTING_PASTE_CURSOR_LOC",
			"SETTING_PASTE_CURSOR_LOC_DESC",
			{ type: "dropdown", options: { front: t("SETTING_CURSOR_FRONT"), back: t("SETTING_CURSOR_BACK") } },
			() => plugin.settings.pasteHandling.cursorLocation,
			async (rawValue) => {
				const value = rawValue as "front" | "back";
				plugin.settings.pasteHandling.cursorLocation = value;
				await plugin.saveSettings();
			}
		);

		rows(contentWrapper).field(
			"SETTING_NEVER_PROCESS",
			"SETTING_NEVER_PROCESS_DESC",
			{ type: "text" },
			() => plugin.settings.pasteHandling.neverProcessFilenames,
			async (value) => {
				plugin.settings.pasteHandling.neverProcessFilenames = value;
				await plugin.saveSettings();
			}
		);
	}

	// --- Cloud Upload Settings (only show when cloud mode is selected) ---
	if (plugin.settings.pasteHandling.mode === "cloud") {
		const cloudSettingsContainer =
			"field" in contentWrapper ? contentWrapper : contentWrapper.createDiv("cloud-settings-container");

		rows(cloudSettingsContainer).field(
			"SETTING_REMOTE_SERVER_MODE",
			"SETTING_REMOTE_SERVER_MODE_DESC",
			{ type: "toggle" },
			() => plugin.settings.pasteHandling.cloud.remoteServerMode,
			async (value) => {
				plugin.settings.pasteHandling.cloud.remoteServerMode = value;
				if (value) {
					plugin.settings.pasteHandling.cloud.workOnNetWork = false;
				}
				await plugin.saveSettings();
				refreshDisplay();
			}
		);

		// Uploader Type
		rows(cloudSettingsContainer).field(
			"SETTING_UPLOADER_NAME",
			"SETTING_UPLOADER_DESC",
			{
				type: "dropdown",
				options: {
					PicGo: t("SETTING_UPLOADER_PICGO"),
					"PicGo-Core": t("SETTING_UPLOADER_PICGO_CORE"),
					PicList: t("SETTING_UPLOADER_PICLIST")
				}
			},
			() => plugin.settings.pasteHandling.cloud.uploader,
			async (value: string) => {
				plugin.settings.pasteHandling.cloud.uploader = value;
				await plugin.saveSettings();
				refreshDisplay(); // Re-render to show/hide relevant settings
			}
		);

		// Show PicGo server settings for PicGo and PicList
		if (
			plugin.settings.pasteHandling.cloud.uploader === "PicGo" ||
			plugin.settings.pasteHandling.cloud.uploader === "PicList"
		) {
			rows(cloudSettingsContainer).field(
				"SETTING_UPLOAD_SERVER_NAME",
				"SETTING_UPLOAD_SERVER_DESC",
				{ type: "text", placeholder: t("PLACEHOLDER_UPLOAD_SERVER") },
				() => plugin.settings.pasteHandling.cloud.uploadServer,
				async (value) => {
					plugin.settings.pasteHandling.cloud.uploadServer = value;
					await plugin.saveSettings();
				}
			);

			if (plugin.settings.pasteHandling.cloud.uploader === "PicList") {
				rows(cloudSettingsContainer).field(
					"SETTING_DELETE_SERVER_NAME",
					"SETTING_DELETE_SERVER_DESC",
					{ type: "text", placeholder: t("PLACEHOLDER_DELETE_SERVER") },
					() => plugin.settings.pasteHandling.cloud.deleteServer,
					async (value) => {
						plugin.settings.pasteHandling.cloud.deleteServer = value;
						await plugin.saveSettings();
					}
				);
			}
		}

		// Show PicGo-Core path for PicGo-Core
		if (plugin.settings.pasteHandling.cloud.uploader === "PicGo-Core") {
			rows(cloudSettingsContainer).field(
				"SETTING_PICGO_CORE_PATH_NAME",
				"SETTING_PICGO_CORE_PATH_DESC",
				{ type: "text", placeholder: t("PLACEHOLDER_PICGO_CORE_PATH") },
				() => plugin.settings.pasteHandling.cloud.picgoCorePath,
				async (value) => {
					plugin.settings.pasteHandling.cloud.picgoCorePath = value;
					await plugin.saveSettings();
				}
			);
		}

		// --- Cloud Link Format Setting ---
		rows(cloudSettingsContainer).field(
			"LABEL_CLOUD_LINK_FORMAT",
			"DESC_CLOUD_LINK_FORMAT",
			{
				type: "dropdown",
				options: { markdown: t("SETTING_CLOUD_LINK_MARKDOWN"), wikilink: t("SETTING_CLOUD_LINK_WIKILINK") }
			},
			() => plugin.settings.pasteHandling.cloud.cloudLinkFormat || "markdown",
			async (rawValue) => {
				const value = rawValue as "markdown" | "wikilink";
				plugin.settings.pasteHandling.cloud.cloudLinkFormat = value;
				await plugin.saveSettings();
			}
		);

		// Image Size Settings
		rows(cloudSettingsContainer).custom(
			"SETTING_IMG_SIZE_SOURCE_NAME",
			"SETTING_IMG_SIZE_SOURCE_DESC",
			(row) => {
				row.setTooltip(t("SETTING_IMG_SIZE_SOURCE_TOOLTIP")).addDropdown((dropdown) =>
					dropdown
						.addOption("settings", t("SETTING_IMG_SIZE_SETTINGS"))
						.addOption("actual", t("SETTING_IMG_SIZE_ACTUAL"))
						.setValue(plugin.settings.pasteHandling.cloud.imageSizeSource)
						.onChange(async (value: "settings" | "actual") => {
							plugin.settings.pasteHandling.cloud.imageSizeSource = value;
							await plugin.saveSettings();
							refreshDisplay(); // Refresh to show/hide width/height inputs
						})
				);
			}
		);

		// Only show width/height inputs when using 'settings' mode
		if (plugin.settings.pasteHandling.cloud.imageSizeSource === "settings") {
			rows(cloudSettingsContainer).field(
				"SETTING_IMG_WIDTH",
				"SETTING_IMG_WIDTH_DESC",
				{ type: "text", placeholder: t("PLACEHOLDER_IMG_WIDTH") },
				() => plugin.settings.pasteHandling.cloud.imageSizeWidth?.toString() || "",
				async (value) => {
					plugin.settings.pasteHandling.cloud.imageSizeWidth = parseOptionalDimension(value);
					await plugin.saveSettings();
				}
			);

			rows(cloudSettingsContainer).field(
				"SETTING_IMG_HEIGHT",
				"SETTING_IMG_HEIGHT_DESC",
				{ type: "text", placeholder: t("PLACEHOLDER_IMG_HEIGHT") },
				() => plugin.settings.pasteHandling.cloud.imageSizeHeight?.toString() || "",
				async (value) => {
					plugin.settings.pasteHandling.cloud.imageSizeHeight = parseOptionalDimension(value);
					await plugin.saveSettings();
				}
			);
		}

		// Network Image Settings
		if (plugin.settings.pasteHandling.cloud.remoteServerMode) {
			rows(cloudSettingsContainer).custom(
				"SETTING_WORK_ON_NETWORK",
				"SETTING_WORK_ON_NETWORK_REMOTE_DISABLED_DESC",
				() => {}
			);
		} else {
			rows(cloudSettingsContainer).field(
				"SETTING_WORK_ON_NETWORK",
				"SETTING_WORK_ON_NETWORK_DESC",
				{ type: "toggle" },
				() => plugin.settings.pasteHandling.cloud.workOnNetWork,
				async (value) => {
					if (value && plugin.settings.pasteHandling.cloud.remoteServerMode) {
						plugin.settings.pasteHandling.cloud.workOnNetWork = false;
						new Notice(t("NOTICE_NETWORK_DISABLED_IN_REMOTE_MODE"));
					} else {
						plugin.settings.pasteHandling.cloud.workOnNetWork = value;
					}
					await plugin.saveSettings();
					refreshDisplay();
				}
			);
		}

		if (
			!plugin.settings.pasteHandling.cloud.remoteServerMode &&
			plugin.settings.pasteHandling.cloud.workOnNetWork
		) {
			rows(cloudSettingsContainer).field(
				"SETTING_NETWORK_BLACKLIST",
				"SETTING_NETWORK_BLACKLIST_DESC",
				{ type: "textarea", placeholder: t("PLACEHOLDER_NETWORK_BLACKLIST") },
				() => plugin.settings.pasteHandling.cloud.newWorkBlackDomains,
				async (value) => {
					plugin.settings.pasteHandling.cloud.newWorkBlackDomains = value;
					await plugin.saveSettings();
				}
			);
		}

		// Apply Image Settings
		rows(cloudSettingsContainer).field(
			"SETTING_APPLY_IMAGE",
			"SETTING_APPLY_IMAGE_DESC",
			{ type: "toggle" },
			() => plugin.settings.pasteHandling.cloud.applyImage,
			async (value) => {
				plugin.settings.pasteHandling.cloud.applyImage = value;
				await plugin.saveSettings();
			}
		);
	}
	return contentWrapper;
}

function parseOptionalDimension(value: string): number | undefined {
	const trimmed = value.trim();
	if (!/^\d+$/.test(trimmed)) return undefined;
	const parsed = Number(trimmed);
	return Number.isSafeInteger(parsed) && parsed > 0 ? Math.min(parsed, 100_000) : undefined;
}
