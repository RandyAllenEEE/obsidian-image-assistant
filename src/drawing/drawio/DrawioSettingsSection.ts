import { observe } from "../../utils/settings/lifecycle";
import { fieldsFor, settingsOf } from "../../utils/settings/fields";
import { rows, type Target } from "../../setting-rows";
import { Notice } from "obsidian";
import type ImageConverterPlugin from "../../main";
import { t } from "../../lang/helpers";
import { addSecretSettingControl } from "../../settings/components/SecretSettingControl";
import { createCollapsibleSettingsSection } from "../../settings/components/CollapsibleSettingsSection";
import type { SettingsUIState } from "../../settings/types";
import { buildDrawioEmbedUrl } from "./DrawioEmbedUrl";

export function renderDrawioSettingsSection(
	contentEl: Target,
	plugin: ImageConverterPlugin,
	state: SettingsUIState,
	refreshDisplay: () => void
): void {
	const drawio = plugin.settings.drawing.drawio;
	const settings = settingsOf(plugin);
	rows(contentEl).custom("SETTING_DRAWING_EMBED_URL", "SETTING_DRAWING_EMBED_URL_DESC", (urlSetting) => {
		urlSetting.addText((text) => {
			text.setPlaceholder("https://embed.diagrams.net/")
				.setValue(drawio.embedUrl)
				.onChange(observe(async (value) => {
					const isCurrent = settings.beginEdit("drawing.drawio.embedUrl");
					await settings.write("drawing.drawio.embedUrl", value);
					if (isCurrent()) plugin.drawingModule.notifyEmbedUrlChanged();
				}));
			text.inputEl.addClass("image-assistant-drawing-url-input");
		});
		try {
			const result = buildDrawioEmbedUrl(drawio.embedUrl);
			if (result.warning)
				urlSetting.descEl.createDiv({
					cls: "image-assistant-drawing-setting-warning",
					text: result.warning
				});
		} catch (error) {
			urlSetting.descEl.createDiv({
				cls: "image-assistant-drawing-setting-error",
				text: error instanceof Error ? error.message : String(error)
			});
		}
	});
	fieldsFor(rows(contentEl), settingsOf(plugin)).field({
		name: "SETTING_DRAWING_THEME",
		desc: "SETTING_DRAWING_THEME_DESC",
		control: {
			type: "dropdown",
			options: {
				kennedy: t("SETTING_DRAWING_THEME_KENNEDY"),
				atlas: t("SETTING_DRAWING_THEME_ATLAS"),
				dark: t("SETTING_DRAWING_THEME_DARK"),
				minimal: t("SETTING_DRAWING_THEME_MINIMAL"),
				sketch: t("SETTING_DRAWING_THEME_SKETCH"),
				simple: t("SETTING_DRAWING_THEME_SIMPLE")
			}
		},
		path: "drawing.drawio.theme",
		onChanged: async () => { await plugin.drawingModule.refreshAppearance(); }
	});
	fieldsFor(rows(contentEl), settingsOf(plugin)).field({
		name: "SETTING_DRAWING_FOLLOW_THEME",
		desc: "SETTING_DRAWING_FOLLOW_THEME_DESC",
		control: { type: "toggle" },
		path: "drawing.drawio.followObsidianTheme",
		onChanged: async () => { await plugin.drawingModule.refreshAppearance(); }
	});
	rows(contentEl).custom("SETTING_DRAWING_TEST", "SETTING_DRAWING_TEST_DESC", (row) => {
		row.addButton((button) =>
			button.setButtonText(t("SETTING_DRAWING_TEST_BUTTON")).onClick(async () => {
				button.setDisabled(true);
				try {
					const completed = await plugin.drawingModule.testDrawioConnection(row.settingEl);
					if (completed) new Notice(t("NOTICE_DRAWING_CONNECTION_OK"));
				} catch (error) {
					new Notice(
						t("NOTICE_DRAWING_CONNECTION_FAILED", [
							error instanceof Error ? error.message : String(error)
						])
					);
				} finally {
					button.setDisabled(false);
				}
			})
		);
	});

	const nextAi = drawio.nextAi;
	const onChange = async (value: boolean) => {
		const isCurrent = settings.beginEdit("drawing.drawio.nextAi.enabled");
		await settings.write("drawing.drawio.nextAi.enabled", value);
		if (!isCurrent()) return;
		plugin.drawingModule.refreshNextAi();
		refreshDisplay();
	};
	let nestedContent: Target;
	if ("field" in contentEl) {
		nestedContent = contentEl;
		contentEl.field("SETTING_NEXT_AI_SECTION", undefined, { type: "toggle" }, () => nextAi.enabled, onChange, [
			"Next AI",
			"API"
		]);
	} else {
		const nested = createCollapsibleSettingsSection(contentEl, {
			title: t("SETTING_NEXT_AI_SECTION"),
			sectionClass: "image-assistant-next-ai-settings-section",
			isCollapsed: () => state.nextAiSectionCollapsed,
			setCollapsed: (collapsed) => {
				state.nextAiSectionCollapsed = collapsed;
			}
		});
		nested.header.addToggle((toggle) => toggle.setValue(nextAi.enabled).onChange(observe(onChange)));
		nestedContent = nested.contentEl;
	}
	if (!nextAi.enabled) return;

	if ("field" in nestedContent) nestedContent.custom("SETTING_NEXT_AI_SECURITY_WARNING", undefined, () => {});
	else
		nestedContent.createDiv({
			cls: "image-assistant-drawing-setting-warning",
			text: t("SETTING_NEXT_AI_SECURITY_WARNING")
		});
	fieldsFor(rows(nestedContent), settingsOf(plugin)).field({
		name: "SETTING_NEXT_AI_SERVICE_URL",
		desc: "SETTING_NEXT_AI_SERVICE_URL_DESC",
		control: { type: "text", placeholder: "https://next-ai-drawio.example.com/" },
		path: "drawing.drawio.nextAi.serviceUrl"
	});

	rows(nestedContent).custom(
		"SETTING_NEXT_AI_ACCESS_CODE",
		"SETTING_NEXT_AI_ACCESS_CODE_DESC",
		(accessSetting) => {
			addSecretSettingControl(
				accessSetting,
				plugin.app,
				nextAi.accessCodeSecretId,
				async (value) => {
					nextAi.accessCodeSecretId = value;
					await plugin.saveSettings();
				},
				"image-assistant-next-ai-access-code"
			);
		}
	);

	fieldsFor(rows(nestedContent), settingsOf(plugin)).field({
		name: "SETTING_NEXT_AI_API_BASE_URL",
		desc: "SETTING_NEXT_AI_API_BASE_URL_DESC",
		control: { type: "text", placeholder: "https://api.openai.com/v1" },
		path: "drawing.drawio.nextAi.apiBaseUrl"
	});
	rows(nestedContent).custom("SETTING_NEXT_AI_API_KEY", "SETTING_NEXT_AI_API_KEY_DESC", (keySetting) => {
		addSecretSettingControl(
			keySetting,
			plugin.app,
			nextAi.apiKeySecretId,
			async (value) => {
				nextAi.apiKeySecretId = value;
				await plugin.saveSettings();
			},
			"image-assistant-next-ai-api-key"
		);
	});
	fieldsFor(rows(nestedContent), settingsOf(plugin)).field({
		name: "SETTING_NEXT_AI_MODEL",
		desc: "SETTING_NEXT_AI_MODEL_DESC",
		control: { type: "text", placeholder: "gpt-4.1" },
		path: "drawing.drawio.nextAi.model"
	});
	rows(nestedContent).custom("SETTING_NEXT_AI_SYSTEM_MESSAGE", "SETTING_NEXT_AI_SYSTEM_MESSAGE_DESC", (row) => {
		row.addTextArea((text) => {
			text.setValue(nextAi.customSystemMessage).onChange(observe(async (value) => {
				nextAi.customSystemMessage = value;
				await plugin.saveSettings();
			}));
			text.inputEl.rows = 3;
		});
	});
	fieldsFor(rows(nestedContent), settingsOf(plugin)).field({
		name: "SETTING_NEXT_AI_MINIMAL_STYLE",
		desc: "SETTING_NEXT_AI_MINIMAL_STYLE_DESC",
		control: { type: "toggle" },
		path: "drawing.drawio.nextAi.minimalStyle"
	});
	fieldsFor(rows(nestedContent), settingsOf(plugin)).field({
		name: "SETTING_NEXT_AI_VISUAL_VALIDATION",
		desc: "SETTING_NEXT_AI_VISUAL_VALIDATION_DESC",
		control: {
			type: "dropdown",
			options: {
				disabled: t("SETTING_NEXT_AI_VISUAL_VALIDATION_DISABLED"),
				"user-model": t("SETTING_NEXT_AI_VISUAL_VALIDATION_USER_MODEL"),
				"next-ai-server": t("SETTING_NEXT_AI_VISUAL_VALIDATION_SERVER")
			}
		},
		path: "drawing.drawio.nextAi.visualValidationMode"
	});
	fieldsFor(rows(nestedContent), settingsOf(plugin)).field({
		name: "SETTING_NEXT_AI_SEND_SHORTCUT",
		desc: "SETTING_NEXT_AI_SEND_SHORTCUT_DESC",
		control: {
			type: "dropdown",
			options: { "mod-enter": t("SETTING_NEXT_AI_SEND_MOD_ENTER"), enter: t("SETTING_NEXT_AI_SEND_ENTER") }
		},
		path: "drawing.drawio.nextAi.sendShortcut"
	});
	fieldsFor(rows(nestedContent), settingsOf(plugin)).field({
		name: "SETTING_NEXT_AI_ALLOW_HTTP",
		desc: "SETTING_NEXT_AI_ALLOW_HTTP_DESC",
		control: { type: "toggle" },
		path: "drawing.drawio.nextAi.allowInsecureRemoteHttp"
	});
	rows(nestedContent).custom("SETTING_NEXT_AI_TEST", "SETTING_NEXT_AI_TEST_DESC", (row) => {
		row.addButton((button) =>
			button.setButtonText(t("SETTING_NEXT_AI_TEST_BUTTON")).onClick(async () => {
				button.setDisabled(true);
				try {
					await plugin.drawingModule.testNextAiConnection();
					new Notice(t("NOTICE_NEXT_AI_CONNECTION_OK"));
				} catch (error) {
					new Notice(
						t("NOTICE_NEXT_AI_CONNECTION_FAILED", [
							error instanceof Error ? error.message : String(error)
						])
					);
				} finally {
					button.setDisabled(false);
				}
			})
		);
	});
}
