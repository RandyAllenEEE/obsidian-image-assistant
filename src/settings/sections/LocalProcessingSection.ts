import { observe } from "../../utils/settings/lifecycle";
import { fieldsFor, settingsOf } from "../../utils/settings/fields";
import type { Fields } from "../../searchable-settings";
import { Notice, Setting } from "obsidian";
import ImageConverterPlugin from "../../main";
import { AvifEncoder, EnlargeReduce, LocalExternalToolSettings, ResizeMode } from "../types";
import { t } from "../../lang/helpers";
import { AVIF_ENCODER_CONFIGS, ImageProcessor } from "../../local/ImageProcessor";
import { findFfmpegExecutablePath, normalizeExecutablePath } from "../../utils/ffmpegPath";
import { addInfoIcon } from "../../utils/settingInfo";
import { AvailableVariablesModal } from "../SettingsModals";

interface RenderContext {
	plugin: ImageConverterPlugin;
	refreshDisplay: () => void;
}

function showFolderPreview(row: Setting, plugin: ImageConverterPlugin, template = "", allowPath = false) {
    if (!/{(?:directory|folder):/i.test(template)) {
        row.setDesc("");
        return;
    }
    const note = plugin.app.workspace.getActiveFile();
    if (!note) {
        row.setDesc(t("MSG_OPEN_MD_DOC"));
        return;
    }
    try {
        const value = plugin.variableProcessor.previewFolders(template, note.path, allowPath);
        row.setDesc(t("FOLDER_PREVIEW", [value]));
    } catch (error) {
        row.setDesc(error instanceof Error ? error.message : String(error));
    }
}

export function renderFolder(container: Fields, context: RenderContext): void {
	const destination = context.plugin.settings.localProcessing.destination;

	fieldsFor(container, settingsOf(context.plugin)).field({
		name: "TAB_FOLDER",
		control: {
			type: "dropdown",
			options: {
				DEFAULT: t("OPTION_FOLDER_DEFAULT"),
				ROOT: t("OPTION_FOLDER_ROOT"),
				CURRENT: t("OPTION_FOLDER_CURRENT"),
				SUBFOLDER: t("OPTION_FOLDER_SUBFOLDER"),
				CUSTOM: t("OPTION_FOLDER_CUSTOM")
			}
		},
		path: "localProcessing.destination.type",
		refresh: () => context.refreshDisplay()
	});

	if (destination.type === "SUBFOLDER") {
		container.custom("MODAL_LABEL_SUBFOLDER_TEMPLATE", undefined, (setting) => {
			showFolderPreview(setting, context.plugin, destination.subfolderTemplate);
			setting.addText((text) => {
				text.setValue(destination.subfolderTemplate || "").onChange(observe(async (value) => {
					destination.subfolderTemplate = value;
					showFolderPreview(setting, context.plugin, value);
					await context.plugin.saveSettings();
				}));
				text.inputEl.setAttr("spellcheck", "false");
			});
			addVariablesButton(setting, context);
		});
	}

	if (destination.type === "CUSTOM") {
		container.custom("LABEL_CUSTOM_PATH", undefined, (setting) => {
			showFolderPreview(setting, context.plugin, destination.customTemplate, true);
			setting.addText((text) => {
				text.setValue(destination.customTemplate || "").onChange(observe(async (value) => {
					destination.customTemplate = value;
					showFolderPreview(setting, context.plugin, value, true);
					await context.plugin.saveSettings();
				}));
				text.inputEl.setAttr("spellcheck", "false");
			});
			addVariablesButton(setting, context);
		});
	}
}

export function renderFilename(container: Fields, context: RenderContext): void {
	const filename = context.plugin.settings.localProcessing.filename;

	container.custom("LABEL_CUSTOM_IMAGENAME", undefined, (templateSetting) => {
		showFolderPreview(templateSetting, context.plugin, filename.customTemplate);
		templateSetting.addText((text) => {
			text.setValue(filename.customTemplate || "").onChange(observe(async (value) => {
				filename.customTemplate = value;
				showFolderPreview(templateSetting, context.plugin, value);
				await context.plugin.saveSettings();
			}));
			text.inputEl.setAttr("spellcheck", "false");
		});
		addVariablesButton(templateSetting, context);
	});

	container.custom("LABEL_SKIP_RENAME_PATTERNS", undefined, (row) => {
		row.addText((text) => {
			text.setValue(filename.skipRenamePatterns || "").onChange(observe(async (value) => {
				filename.skipRenamePatterns = value;
				await context.plugin.saveSettings();
			}));
			text.inputEl.setAttr("spellcheck", "false");
		});
	});

	fieldsFor(container, settingsOf(context.plugin)).field({
		name: "LABEL_CONFLICT_RESOLUTION",
		control: {
			type: "dropdown",
			options: {
				increment: t("OPTION_INCREMENT"),
				reuse: t("OPTION_REUSE"),
				skip: t("OPTION_SKIP"),
				overwrite: t("OPTION_OVERWRITE")
			}
		},
		path: "localProcessing.filename.conflictResolution"
	});
}

function addVariablesButton(setting: Setting, context: RenderContext): void {
	setting.addExtraButton((button) => {
		button
			.setIcon("braces")
			.setTooltip(t("TOOLTIP_SHOW_VARIABLES"))
			.onClick(() => {
				new AvailableVariablesModal(context.plugin.app, context.plugin.variableProcessor).open();
			});
	});
}

export function renderConversion(container: Fields, context: RenderContext): void {
	const conversion = context.plugin.settings.localProcessing.conversion;
	const tools = context.plugin.settings.localProcessing.externalTools;

	fieldsFor(container, settingsOf(context.plugin)).field({
		name: "LABEL_OUTPUT_FORMAT",
		control: {
			type: "dropdown",
			options: {
				WEBP: t("SETTING_FORMAT_WEBP"),
				JPEG: t("SETTING_FORMAT_JPEG"),
				PNG: t("SETTING_FORMAT_PNG"),
				ORIGINAL: t("SETTING_FORMAT_ORIGINAL"),
				NONE: t("SETTING_FORMAT_NONE"),
				PNGQUANT: t("SETTING_FORMAT_PNGQUANT"),
				AVIF: t("SETTING_FORMAT_AVIF")
			}
		},
		path: "localProcessing.conversion.outputFormat",
		refresh: () => context.refreshDisplay()
	});

	if (["WEBP", "JPEG", "ORIGINAL"].includes(conversion.outputFormat)) {
		fieldsFor(container, settingsOf(context.plugin)).field({
			name: "LABEL_QUALITY",
			control: { type: "slider", min: 1, max: 100, step: 1 },
			path: "localProcessing.conversion.quality"
		});
	}

	if (conversion.outputFormat === "PNG") {
		fieldsFor(container, settingsOf(context.plugin)).field({
			name: "MODAL_COLOR_DEPTH",
			control: { type: "slider", min: 0, max: 1, step: 0.1 },
			path: "localProcessing.conversion.colorDepth"
		});
	}

	if (["PNGQUANT", "AVIF"].includes(conversion.outputFormat)) {
		fieldsFor(container, settingsOf(context.plugin)).field({
			name: "SETTING_USE_DIRECT_VAULT_PATH",
			desc: "SETTING_USE_DIRECT_VAULT_PATH_DESC",
			control: { type: "toggle" },
			path: "localProcessing.externalTools.useSystemPathForBinary"
		});
	}

	if (conversion.outputFormat === "PNGQUANT") {
		fieldsFor(container, settingsOf(context.plugin)).field({
			name: "MODAL_PNGQUANT_PATH",
			control: { type: "text" },
			path: "localProcessing.externalTools.pngquantExecutablePath"
		});
		fieldsFor(container, settingsOf(context.plugin)).field({
			name: "MODAL_PNGQUANT_QUALITY",
			control: { type: "text" },
			path: "localProcessing.externalTools.pngquantQuality"
		});
	}

	if (conversion.outputFormat === "AVIF") {
		const activeEncoder = getActiveAvifEncoder(tools);
		const encoderConfig = activeEncoder
			? AVIF_ENCODER_CONFIGS[activeEncoder]
			: AVIF_ENCODER_CONFIGS["libaom-av1"];

		container.custom("MODAL_FFMPEG_PATH", undefined, (row) => {
			row.setTooltip(t("TOOLTIP_FFMPEG_PATH"))
				.addText((text) =>
					text.setValue(tools.ffmpegExecutablePath).onChange(observe(async (value) => {
						const previousPath = normalizeExecutablePath(tools.ffmpegExecutablePath);
						const nextPath = normalizeExecutablePath(value);
						if (previousPath !== nextPath) {
							ImageProcessor.clearAvifEncoderCache(previousPath);
							tools.ffmpegDetectedEncoder = undefined;
							tools.ffmpegDetectedEncoderPath = undefined;
						}
						tools.ffmpegExecutablePath = value;
						await context.plugin.saveSettings();
					}))
				)
				.addExtraButton((button) => {
					button
						.setIcon("search")
						.setTooltip(t("BUTTON_FIND_FFMPEG"))
						.onClick(observe(async () => {
							const foundPath = await findFfmpegExecutablePath(context.plugin.app);
							if (!foundPath) {
								new Notice(t("NOTICE_FFMPEG_NOT_FOUND"));
								return;
							}
							const previousPath = normalizeExecutablePath(tools.ffmpegExecutablePath);
							tools.ffmpegExecutablePath = foundPath;
							tools.ffmpegDetectedEncoder = undefined;
							tools.ffmpegDetectedEncoderPath = undefined;
							ImageProcessor.clearAvifEncoderCache(previousPath);
							await context.plugin.saveSettings();
							new Notice(t("NOTICE_FFMPEG_DETECTED", [foundPath]));
							context.refreshDisplay();
						}));
				})
				.then((setting) => addInfoIcon(setting, t("TOOLTIP_FFMPEG_PATH")));
		});

		container.custom("MODAL_AVIF_ENCODER", undefined, (row) => {
			row.setDesc(
				activeEncoder ? t("DESC_AVIF_ENCODER_CURRENT", [activeEncoder]) : t("DESC_AVIF_ENCODER_DETECTION")
			).addExtraButton((button) => {
				button
					.setIcon("cpu")
					.setTooltip(t("BUTTON_DETECT_ENCODER"))
					.onClick(observe(async () => {
						const executablePath = normalizeExecutablePath(tools.ffmpegExecutablePath);
						if (!executablePath) {
							new Notice(t("ERROR_FFMPEG_NOT_SET"));
							return;
						}

						ImageProcessor.clearAvifEncoderCache(executablePath);
						const encoder = await context.plugin.imageProcessor.detectAvifEncoder(
							executablePath,
							tools.ffmpegDetectedEncoder,
							{ forceProbe: true }
						);
						if (!encoder) {
							tools.ffmpegDetectedEncoder = undefined;
							tools.ffmpegDetectedEncoderPath = undefined;
							await context.plugin.saveSettings();
							new Notice(t("NOTICE_ENCODER_NOT_FOUND"));
							context.refreshDisplay();
							return;
						}

						tools.ffmpegExecutablePath = executablePath;
						tools.ffmpegDetectedEncoder = encoder;
						tools.ffmpegDetectedEncoderPath = executablePath;
						await context.plugin.saveSettings();
						new Notice(t("NOTICE_ENCODER_DETECTED", [encoder]));
						context.refreshDisplay();
					}));
			});
		});

		container.custom("MODAL_FFMPEG_CRF", undefined, (row) => {
			row.setDesc(t("DESC_FFMPEG_CRF_RANGE", [encoderConfig.crfMin, encoderConfig.crfMax])).addSlider(
				(slider) =>
					slider
						.setLimits(encoderConfig.crfMin, encoderConfig.crfMax, 1)
						.setValue(Math.max(encoderConfig.crfMin, Math.min(encoderConfig.crfMax, tools.ffmpegCrf)))
						.setDynamicTooltip()
						.onChange(observe(async (value) => {
							tools.ffmpegCrf = value;
							await context.plugin.saveSettings();
						}))
			);
		});
		container.custom("MODAL_FFMPEG_PRESET", undefined, (row) => {
			row.addDropdown((dropdown) => {
				getAvifPresetOptions(activeEncoder, tools.ffmpegPreset).forEach((option) =>
					dropdown.addOption(option, option)
				);
				dropdown.setValue(tools.ffmpegPreset).onChange(observe(async (value) => {
					tools.ffmpegPreset = value;
					await context.plugin.saveSettings();
				}));
			});
		});
	}

	renderResizeTarget(container, conversion, context);

	container.custom("LABEL_SKIP_CONVERSION_PATTERNS", undefined, (row) => {
		row.addText((text) => {
			text.setValue(conversion.skipConversionPatterns || "").onChange(observe(async (value) => {
				conversion.skipConversionPatterns = value;
				await context.plugin.saveSettings();
			}));
			text.inputEl.setAttr("spellcheck", "false");
		});
	});

	fieldsFor(container, settingsOf(context.plugin)).field({
		name: "LABEL_MINIMUM_SAVINGS",
		control: { type: "number", min: 0, step: 1 },
		path: "localProcessing.conversion.minimumCompressionSavingsInKB",
		validate: value => Number.isSafeInteger(value) && value >= 0,
		validationMessage: t("SETTING_INTEGER_NONNEGATIVE")
	});
}

function renderResizeTarget(
	container: Fields,
	conversion: {
		resizeMode: ResizeMode;
		desiredWidth: number;
		desiredHeight: number;
		desiredLongestEdge: number;
		enlargeOrReduce: EnlargeReduce;
		allowLargerFiles: boolean;
	},
	context: RenderContext
): void {
	fieldsFor(container, settingsOf(context.plugin)).field({
		name: "SETTING_RESIZE_MODE",
		control: {
			type: "dropdown",
			options: {
				None: t("SETTING_RESIZE_NONE"),
				Fit: t("SETTING_RESIZE_FIT"),
				Fill: t("SETTING_RESIZE_FILL"),
				LongestEdge: t("SETTING_RESIZE_LONGEST"),
				ShortestEdge: t("SETTING_RESIZE_SHORTEST"),
				Width: t("SETTING_RESIZE_WIDTH"),
				Height: t("SETTING_RESIZE_HEIGHT")
			}
		},
		path: "localProcessing.conversion.resizeMode",
		refresh: () => context.refreshDisplay()
	});

	if (["Fit", "Fill", "Width"].includes(conversion.resizeMode)) {
		addNumberSetting(
			container,
			"LABEL_WIDTH",
			() => conversion.desiredWidth,
			async (value) => {
				conversion.desiredWidth = value;
				await context.plugin.saveSettings();
			}
		);
	}
	if (["Fit", "Fill", "Height"].includes(conversion.resizeMode)) {
		addNumberSetting(
			container,
			"LABEL_HEIGHT",
			() => conversion.desiredHeight,
			async (value) => {
				conversion.desiredHeight = value;
				await context.plugin.saveSettings();
			}
		);
	}
	if (["LongestEdge", "ShortestEdge"].includes(conversion.resizeMode)) {
		addNumberSetting(
			container,
			conversion.resizeMode === "LongestEdge" ? "MODAL_DESIRED_LONG" : "MODAL_DESIRED_SHORT",
			() => conversion.desiredLongestEdge,
			async (value) => {
				conversion.desiredLongestEdge = value;
				await context.plugin.saveSettings();
			}
		);
	}

	fieldsFor(container, settingsOf(context.plugin)).field({
		name: "MODAL_ENLARGE_REDUCE",
		control: {
			type: "dropdown",
			options: {
				Always: t("OPTION_ALWAYS"),
				Reduce: t("OPTION_REDUCE"),
				Enlarge: t("OPTION_ENLARGE"),
				Auto: t("OPTION_AUTO")
			}
		},
		path: "localProcessing.conversion.enlargeOrReduce"
	});

	fieldsFor(container, settingsOf(context.plugin)).field({
		name: "MODAL_LABEL_ALLOW_LARGER",
		control: { type: "toggle" },
		path: "localProcessing.conversion.allowLargerFiles"
	});
}

export function renderLink(container: Fields, context: RenderContext): void {
	const link = context.plugin.settings.localProcessing.link;

	fieldsFor(container, settingsOf(context.plugin)).field({
		name: "TAB_LINK_FORMAT",
		control: { type: "dropdown", options: { wikilink: t("OPTION_WIKILINK"), markdown: t("OPTION_MARKDOWN") } },
		path: "localProcessing.link.linkFormat"
	});

	fieldsFor(container, settingsOf(context.plugin)).field({
		name: "LABEL_PATH_FORMAT",
		control: {
			type: "dropdown",
			options: {
				shortest: t("OPTION_PATH_SHORTEST"),
				relative: t("OPTION_RELATIVE"),
				absolute: t("OPTION_ABSOLUTE")
			}
		},
		path: "localProcessing.link.pathFormat",
		refresh: () => context.refreshDisplay()
	});

	if (link.pathFormat === "relative") {
		fieldsFor(container, settingsOf(context.plugin)).field({
			name: "LABEL_PREPEND_CURRENT_DIR",
			desc: "LABEL_PREPEND_CURRENT_DIR_DESC",
			control: { type: "toggle" },
			path: "localProcessing.link.prependCurrentDir"
		});
	}
}

export function renderEmbedResize(container: Fields, context: RenderContext): void {
	const resize = context.plugin.settings.localProcessing.embedResize;
	const hasConfigurableSize = !["none", "original-width", "original-height"].includes(resize.resizeDimension);

	fieldsFor(container, settingsOf(context.plugin)).field({
		name: "SETTING_EMBED_SIZE",
		desc: "SETTING_EMBED_SIZE_DESC",
		control: {
			type: "dropdown",
			options: {
				none: t("SETTING_RESIZE_DIM_NONE"),
				width: t("SETTING_RESIZE_DIM_WIDTH"),
				height: t("SETTING_RESIZE_DIM_HEIGHT"),
				both: t("SETTING_RESIZE_DIM_BOTH"),
				"longest-edge": t("SETTING_RESIZE_DIM_LONGEST"),
				"shortest-edge": t("SETTING_RESIZE_DIM_SHORTEST"),
				"original-width": t("SETTING_RESIZE_DIM_ORIG_WIDTH"),
				"original-height": t("SETTING_RESIZE_DIM_ORIG_HEIGHT"),
				"editor-max-width": t("SETTING_RESIZE_DIM_EDITOR_MAX")
			}
		},
		path: "localProcessing.embedResize.resizeDimension",
		refresh: () => context.refreshDisplay()
	});

	if (hasConfigurableSize) {
		fieldsFor(container, settingsOf(context.plugin)).field({
			name: "LABEL_RESIZE_UNITS",
			desc: "LABEL_RESIZE_UNITS_DESC",
			control: { type: "dropdown", options: { pixels: t("OPTION_PIXELS"), percentage: t("OPTION_PERCENTAGE") } },
			path: "localProcessing.embedResize.resizeUnits",
			refresh: () => context.refreshDisplay()
		});
	}

	const unitSuffix = resize.resizeUnits === "percentage" ? "%" : "px";
	if (["width", "both"].includes(resize.resizeDimension)) {
		addNumberSetting(
			container,
			"LABEL_WIDTH",
			() => resize.width,
			async (value) => {
				resize.width = value;
				await context.plugin.saveSettings();
			},
			unitSuffix
		);
	}
	if (["height", "both"].includes(resize.resizeDimension)) {
		addNumberSetting(
			container,
			"LABEL_HEIGHT",
			() => resize.height,
			async (value) => {
				resize.height = value;
				await context.plugin.saveSettings();
			},
			unitSuffix
		);
	}
	if (resize.resizeDimension === "longest-edge") {
		addNumberSetting(
			container,
			"MODAL_DESIRED_LONG",
			() => resize.longestEdge,
			async (value) => {
				resize.longestEdge = value;
				await context.plugin.saveSettings();
			},
			unitSuffix
		);
	}
	if (resize.resizeDimension === "shortest-edge") {
		addNumberSetting(
			container,
			"MODAL_DESIRED_SHORT",
			() => resize.shortestEdge,
			async (value) => {
				resize.shortestEdge = value;
				await context.plugin.saveSettings();
			},
			unitSuffix
		);
	}
	if (resize.resizeDimension === "editor-max-width") {
		addNumberSetting(
			container,
			"SETTING_EDITOR_MAX_WIDTH_VALUE",
			() => resize.editorMaxWidthValue,
			async (value) => {
				resize.editorMaxWidthValue = value;
				await context.plugin.saveSettings();
			},
			unitSuffix
		);
	}

	if (hasConfigurableSize) {
		fieldsFor(container, settingsOf(context.plugin)).field({
			name: "MODAL_LABEL_SCALE_MODE",
			control: {
				type: "dropdown",
				options: { auto: t("OPTION_AUTO"), reduce: t("OPTION_REDUCE"), enlarge: t("OPTION_ENLARGE") }
			},
			path: "localProcessing.embedResize.resizeScaleMode"
		});
	}
}

function getActiveAvifEncoder(tools: LocalExternalToolSettings): AvifEncoder | undefined {
	const encoder = tools.ffmpegDetectedEncoder;
	if (!encoder || !(encoder in AVIF_ENCODER_CONFIGS)) return undefined;

	const encoderPath = tools.ffmpegDetectedEncoderPath;
	if (!encoderPath) return encoder;

	return normalizeExecutablePath(encoderPath) === normalizeExecutablePath(tools.ffmpegExecutablePath)
		? encoder
		: undefined;
}

function getAvifPresetOptions(encoder?: AvifEncoder, currentPreset: string = ""): string[] {
	if (!encoder) {
		return [
			"ultrafast",
			"superfast",
			"veryfast",
			"faster",
			"fast",
			"medium",
			"slow",
			"slower",
			"veryslow",
			"placebo"
		];
	}

	const config = encoder ? AVIF_ENCODER_CONFIGS[encoder] : AVIF_ENCODER_CONFIGS["libaom-av1"];
	const options = config.supportsPreset && config.presetNames?.length ? config.presetNames : ["medium"];
	return currentPreset && !options.includes(currentPreset) ? [currentPreset, ...options] : options;
}

function addNumberSetting(
	container: Fields,
	name: string,
	read: () => number | undefined,
	onChange: (value: number) => Promise<void>,
	unit?: string
): void {
	const valid = (value: number) => Number.isSafeInteger(value) && value >= 0;
	container.field(name, undefined, {
		type: "number", min: 0, step: 1,
		validate: value => valid(value) ? undefined : t("SETTING_INTEGER_NONNEGATIVE")
	}, () => read() ?? 0, async value => {
		if (valid(value)) await onChange(value);
	});
	if (unit) container.items[container.items.length - 1].name = t(name as Parameters<typeof t>[0]) + " (" + unit + ")";
}
