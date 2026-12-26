import { observe } from "../utils/settings/lifecycle";
import { fieldsFor, settingsOf } from "../utils/settings/fields";
import type { Fields } from "../searchable-settings";
import ImageConverterPlugin from "../main";
import { t } from "../lang/helpers";

export function renderOCRSettingsSection(
	containerEl: Fields,
	plugin: ImageConverterPlugin,
	refreshDisplay: () => void
): void {
	const onChange = async (value: boolean) => {
		plugin.settings.ocrSettings.enabled = value;
		await plugin.saveSettings();
		refreshDisplay();
	};
	let settingsContentWrapper = containerEl;
	containerEl.field(
		"SETTING_OCR_SECTION",
		undefined,
		{ type: "toggle" },
		() => plugin.settings.ocrSettings.enabled,
		onChange,
		["OCR", "LaTeX", "SimpleTex", "Pix2Tex", "Texify", "LLM", "Ollama"]
	);

	if (!plugin.settings.ocrSettings.enabled) return;

	fieldsFor(settingsContentWrapper, settingsOf(plugin)).field({
		name: "SETTING_OCR_LATEX_PROVIDER",
		desc: "SETTING_OCR_LATEX_PROVIDER_DESC",
		control: {
			type: "dropdown",
			options: {
				SimpleTex: t("SETTING_OCR_LATEX_PROVIDER_SIMPLETEX"),
				Pix2Tex: t("SETTING_OCR_LATEX_PROVIDER_PIX2TEX"),
				Texify: t("SETTING_OCR_LATEX_PROVIDER_TEXIFY"),
				LLM: t("SETTING_OCR_LATEX_PROVIDER_LLM")
			}
		},
		path: "ocrSettings.latexProvider",
		refresh: refreshDisplay
	});

	// Markdown Provider
	fieldsFor(settingsContentWrapper, settingsOf(plugin)).field({
		name: "SETTING_OCR_MARKDOWN_PROVIDER",
		desc: "SETTING_OCR_MARKDOWN_PROVIDER_DESC",
		control: {
			type: "dropdown",
			options: {
				Texify: t("SETTING_OCR_MARKDOWN_PROVIDER_TEXIFY"),
				LLM: t("SETTING_OCR_MARKDOWN_PROVIDER_LLM")
			}
		},
		path: "ocrSettings.markdownProvider",
		refresh: refreshDisplay
	});

	settingsContentWrapper = settingsContentWrapper.section("SETTING_OCR_SIMPLETEX_SETTINGS");
	fieldsFor(settingsContentWrapper, settingsOf(plugin)).field({
		name: "SETTING_OCR_APP_ID",
		desc: "SETTING_OCR_APP_ID_DESC",
		control: { type: "secret" },
		path: "ocrSettings.simpleTex.appIdSecretId",
		fromStorage: value => value ?? ""
	});
	fieldsFor(settingsContentWrapper, settingsOf(plugin)).field({
		name: "SETTING_OCR_APP_SECRET",
		desc: "SETTING_OCR_APP_SECRET_DESC",
		control: { type: "secret" },
		path: "ocrSettings.simpleTex.appSecretSecretId",
		fromStorage: value => value ?? ""
	});
	fieldsFor(settingsContentWrapper, settingsOf(plugin)).field({
		name: "SETTING_OCR_TOKEN",
		desc: "SETTING_OCR_TOKEN_DESC",
		control: { type: "secret" },
		path: "ocrSettings.simpleTex.tokenSecretId",
		fromStorage: value => value ?? ""
	});
	settingsContentWrapper = settingsContentWrapper.section("SETTING_OCR_PIX2TEX_SETTINGS");
	fieldsFor(settingsContentWrapper, settingsOf(plugin)).field({
		name: "SETTING_OCR_PL_URL",
		desc: "SETTING_OCR_PL_URL_DESC",
		control: { type: "text", placeholder: t("PLACEHOLDER_PIX2TEX_URL") },
		path: "ocrSettings.pix2tex.url"
	});
	fieldsFor(settingsContentWrapper, settingsOf(plugin)).field({
		name: "SETTING_OCR_USERNAME",
		desc: "SETTING_OCR_USERNAME_DESC",
		control: { type: "text" },
		path: "ocrSettings.pix2tex.username"
	});
	fieldsFor(settingsContentWrapper, settingsOf(plugin)).field({
		name: "SETTING_OCR_PASSWORD",
		desc: "SETTING_OCR_PASSWORD_DESC",
		control: { type: "secret" },
		path: "ocrSettings.pix2tex.passwordSecretId",
		fromStorage: value => value ?? ""
	});
	settingsContentWrapper = settingsContentWrapper.section("SETTING_OCR_TEXIFY_SETTINGS");
	fieldsFor(settingsContentWrapper, settingsOf(plugin)).field({
		name: "SETTING_OCR_TEXIFY_URL",
		desc: "SETTING_OCR_PL_URL_DESC",
		control: { type: "text", placeholder: t("PLACEHOLDER_TEXIFY_URL") },
		path: "ocrSettings.texify.url"
	});
	fieldsFor(settingsContentWrapper, settingsOf(plugin)).field({
		name: "SETTING_OCR_USERNAME",
		desc: "SETTING_OCR_USERNAME_DESC",
		control: { type: "text" },
		path: "ocrSettings.texify.username"
	});
	fieldsFor(settingsContentWrapper, settingsOf(plugin)).field({
		name: "SETTING_OCR_PASSWORD",
		desc: "SETTING_OCR_PASSWORD_DESC",
		control: { type: "secret" },
		path: "ocrSettings.texify.passwordSecretId",
		fromStorage: value => value ?? ""
	});
	settingsContentWrapper = settingsContentWrapper.section("SETTING_OCR_LLM_SETTINGS");

	// Provider Type Setting
	fieldsFor(settingsContentWrapper, settingsOf(plugin)).field({
		name: "SETTING_OCR_LLM_PROVIDER_TYPE",
		desc: "SETTING_OCR_LLM_PROVIDER_TYPE_DESC",
		control: {
			type: "dropdown",
			options: { openai: t("SETTING_OCR_LLM_PROVIDER_OPENAI"), ollama: t("SETTING_OCR_LLM_PROVIDER_OLLAMA") }
		},
		path: "ocrSettings.aiModel.providerType",
		fromStorage: value => value || "openai",
		refresh: refreshDisplay
	});

	const isOllama = plugin.settings.ocrSettings.aiModel.providerType === "ollama";

	// Endpoint Setting
	fieldsFor(settingsContentWrapper, settingsOf(plugin)).field({
		name: "SETTING_OCR_LLM_ENDPOINT",
		desc: "SETTING_OCR_LLM_ENDPOINT_DESC",
		control: {
			type: "text",
			placeholder: isOllama
				? t("SETTING_OCR_LLM_ENDPOINT_PLACEHOLDER_OLLAMA")
				: t("SETTING_OCR_LLM_ENDPOINT_PLACEHOLDER_OPENAI")
		},
		path: "ocrSettings.aiModel.endpoint"
	});

	// Model Setting
	fieldsFor(settingsContentWrapper, settingsOf(plugin)).field({
		name: "SETTING_OCR_LLM_MODEL",
		desc: "SETTING_OCR_LLM_MODEL_DESC",
		control: {
			type: "text",
			placeholder: isOllama
				? t("SETTING_OCR_LLM_MODEL_PLACEHOLDER_OLLAMA")
				: t("SETTING_OCR_LLM_MODEL_PLACEHOLDER_OPENAI")
		},
		path: "ocrSettings.aiModel.model"
	});

	fieldsFor(settingsContentWrapper, settingsOf(plugin)).field({
		name: "SETTING_OCR_LLM_KEY",
		desc: "SETTING_OCR_LLM_KEY_DESC",
		control: { type: "secret" },
		path: "ocrSettings.aiModel.apiKeySecretId",
		fromStorage: value => value ?? ""
	});
	if (isOllama) settingsContentWrapper.items.push({name: t("SETTING_OCR_LLM_KEY_OPTIONAL")});
	fieldsFor(settingsContentWrapper, settingsOf(plugin)).field({
		name: "SETTING_OCR_LLM_MAX_TOKENS",
		desc: "SETTING_OCR_LLM_MAX_TOKENS_DESC",
		control: { type: "number", placeholder: t("PLACEHOLDER_MAX_TOKENS"), min: 1, step: 1 },
		path: "ocrSettings.aiModel.maxTokens",
		validate: value => Number.isSafeInteger(value) && value > 0,
		validationMessage: t("SETTING_INTEGER_POSITIVE")
	});

	// Prompts
	settingsContentWrapper = settingsContentWrapper.section("SETTING_OCR_PROMPTS_LABEL");
	settingsContentWrapper.custom("SETTING_OCR_PROMPTS_LATEX", "SETTING_OCR_PROMPTS_LATEX_DESC", (row) => {
		row.addTextArea((text) => {
			text.setValue(plugin.settings.ocrSettings.aiModel.prompts.latex).onChange(observe(async (v) => {
				plugin.settings.ocrSettings.aiModel.prompts.latex = v;
				await plugin.saveSettings();
			}));
			text.inputEl.style.width = "100%";
			text.inputEl.rows = 3;
		});
	});

	settingsContentWrapper.custom(
		"SETTING_OCR_PROMPTS_MARKDOWN",
		"SETTING_OCR_PROMPTS_MARKDOWN_DESC",
		(row) => {
			row.addTextArea((text) => {
				text.setValue(plugin.settings.ocrSettings.aiModel.prompts.markdown).onChange(observe(async (v) => {
					plugin.settings.ocrSettings.aiModel.prompts.markdown = v;
					await plugin.saveSettings();
				}));
				text.inputEl.style.width = "100%";
				text.inputEl.rows = 3;
			});
		}
	);
}
