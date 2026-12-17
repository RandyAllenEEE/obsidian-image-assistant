import { rows, type Target } from "../../setting-rows";
import { Notice, Setting, setIcon } from "obsidian";
import ImageConverterPlugin from "../../main";
import { AvifEncoder, EnlargeReduce, LocalExternalToolSettings, OutputFormat, ResizeMode } from "../types";
import { ResizeDimension, ResizeScaleMode, ResizeUnits } from "../NonDestructiveResizeSettings";
import { t } from "../../lang/helpers";
import { AVIF_ENCODER_CONFIGS, ImageProcessor } from "../../local/ImageProcessor";
import { findFfmpegExecutablePath, normalizeExecutablePath } from "../../utils/ffmpegPath";
import { addInfoIcon } from "../../utils/settingInfo";
import { AvailableVariablesModal } from "../SettingsModals";

const localProcessingPanelId = "image-assistant-local-processing-panel";

interface RenderContext {
	plugin: ImageConverterPlugin;
	containerEl: HTMLElement;
	refreshDisplay: () => void;
	activeTab: "folder" | "filename" | "conversion" | "linkformat" | "resize";
	setActiveTab: (tab: "folder" | "filename" | "conversion" | "linkformat" | "resize") => void;
}

export function renderLocalProcessingSection(context: RenderContext): void {
	if (context.plugin.settings.pasteHandling.mode !== "local") return;

	const wrapper = context.containerEl.createDiv("image-converter-tab-content-wrapper");
	renderTabs(wrapper, context);
	const form = wrapper.createDiv({
		cls: "image-converter-local-processing-form",
		attr: {
			id: localProcessingPanelId,
			role: "tabpanel",
			"aria-labelledby": `image-assistant-tab-${context.activeTab}`
		}
	});

	switch (context.activeTab) {
		case "folder":
			renderFolder(form, context);
			break;
		case "filename":
			renderFilename(form, context);
			break;
		case "conversion":
			renderConversion(form, context);
			break;
		case "linkformat":
			renderLink(form, context);
			break;
		case "resize":
			renderEmbedResize(form, context);
			break;
	}
}

function renderTabs(container: HTMLElement, context: RenderContext): void {
	const tabs = container.createDiv({ cls: "image-converter-setting-tabs", attr: { role: "tablist" } });
	const tabDefs: Array<[RenderContext["activeTab"], string, string]> = [
		["folder", "folder", t("TAB_FOLDER")],
		["filename", "pencil", t("TAB_FILENAME")],
		["conversion", "settings", t("TAB_CONVERSION")],
		["linkformat", "link", t("TAB_LINK_FORMAT")],
		["resize", "frame", t("TAB_EMBED_SIZE")]
	];

	const selectTab = (id: RenderContext["activeTab"]): void => {
		if (context.activeTab === id) return;
		const doc = container.ownerDocument;
		context.setActiveTab(id);
		context.refreshDisplay();
		doc.getElementById(`image-assistant-tab-${id}`)?.focus();
	};

	tabDefs.forEach(([id, icon, label], index) => {
		const active = context.activeTab === id;
		const tab = tabs.createEl("button", {
			cls: `image-converter-tab image-converter-tab-${id}`,
			attr: {
				id: `image-assistant-tab-${id}`,
				type: "button",
				role: "tab",
				tabindex: active ? "0" : "-1",
				"aria-selected": String(active),
				"aria-controls": localProcessingPanelId
			}
		});
		const iconEl = tab.createSpan({ cls: "image-converter-tab-icon" });
		iconEl.setAttr("aria-hidden", "true");
		setIcon(iconEl, icon);
		tab.createSpan({ text: label, cls: "image-converter-tab-label" });
		tab.toggleClass("image-converter-tab-active", active);
		tab.addEventListener("click", () => selectTab(id));
		tab.addEventListener("keydown", (event) => {
			let next: number;
			switch (event.key) {
				case "ArrowLeft":
					next = (index - 1 + tabDefs.length) % tabDefs.length;
					break;
				case "ArrowRight":
					next = (index + 1) % tabDefs.length;
					break;
				case "Home":
					next = 0;
					break;
				case "End":
					next = tabDefs.length - 1;
					break;
				default:
					return;
			}
			event.preventDefault();
			selectTab(tabDefs[next][0]);
		});
	});
}

export function renderFolder(container: Target, context: RenderContext): void {
	const destination = context.plugin.settings.localProcessing.destination;

	rows(container).field(
		"TAB_FOLDER",
		undefined,
		{
			type: "dropdown",
			options: {
				DEFAULT: t("OPTION_FOLDER_DEFAULT"),
				ROOT: t("OPTION_FOLDER_ROOT"),
				CURRENT: t("OPTION_FOLDER_CURRENT"),
				SUBFOLDER: t("OPTION_FOLDER_SUBFOLDER"),
				CUSTOM: t("OPTION_FOLDER_CUSTOM")
			}
		},
		() => destination.type,
		async (value) => {
			destination.type = value as any;
			await context.plugin.saveSettings();
			context.refreshDisplay();
		}
	);

	if (destination.type === "SUBFOLDER") {
		rows(container).custom("MODAL_LABEL_SUBFOLDER_TEMPLATE", undefined, (setting) => {
			setting.addText((text) => {
				text.setValue(destination.subfolderTemplate || "").onChange(async (value) => {
					destination.subfolderTemplate = value;
					await context.plugin.saveSettings();
				});
				text.inputEl.setAttr("spellcheck", "false");
			});
			addVariablesButton(setting, context);
		});
	}

	if (destination.type === "CUSTOM") {
		rows(container).custom("LABEL_CUSTOM_PATH", undefined, (setting) => {
			setting.addText((text) => {
				text.setValue(destination.customTemplate || "").onChange(async (value) => {
					destination.customTemplate = value;
					await context.plugin.saveSettings();
				});
				text.inputEl.setAttr("spellcheck", "false");
			});
			addVariablesButton(setting, context);
		});
	}
}

export function renderFilename(container: Target, context: RenderContext): void {
	const filename = context.plugin.settings.localProcessing.filename;

	rows(container).custom("LABEL_CUSTOM_IMAGENAME", undefined, (templateSetting) => {
		templateSetting.addText((text) => {
			text.setValue(filename.customTemplate || "").onChange(async (value) => {
				filename.customTemplate = value;
				await context.plugin.saveSettings();
			});
			text.inputEl.setAttr("spellcheck", "false");
		});
		addVariablesButton(templateSetting, context);
	});

	rows(container).custom("LABEL_SKIP_RENAME_PATTERNS", undefined, (row) => {
		row.addText((text) => {
			text.setValue(filename.skipRenamePatterns || "").onChange(async (value) => {
				filename.skipRenamePatterns = value;
				await context.plugin.saveSettings();
			});
			text.inputEl.setAttr("spellcheck", "false");
		});
	});

	rows(container).field(
		"LABEL_CONFLICT_RESOLUTION",
		undefined,
		{
			type: "dropdown",
			options: {
				increment: t("OPTION_INCREMENT"),
				reuse: t("OPTION_REUSE"),
				skip: t("OPTION_SKIP"),
				overwrite: t("OPTION_OVERWRITE")
			}
		},
		() => filename.conflictResolution,
		async (value) => {
			filename.conflictResolution = value as any;
			await context.plugin.saveSettings();
		}
	);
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

export function renderConversion(container: Target, context: RenderContext): void {
	const conversion = context.plugin.settings.localProcessing.conversion;
	const tools = context.plugin.settings.localProcessing.externalTools;

	rows(container).field(
		"LABEL_OUTPUT_FORMAT",
		undefined,
		{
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
		() => conversion.outputFormat,
		async (value) => {
			conversion.outputFormat = value as OutputFormat;
			await context.plugin.saveSettings();
			context.refreshDisplay();
		}
	);

	if (["WEBP", "JPEG", "ORIGINAL"].includes(conversion.outputFormat)) {
		rows(container).field(
			"LABEL_QUALITY",
			undefined,
			{ type: "slider", min: 1, max: 100, step: 1 },
			() => conversion.quality,
			async (value) => {
				conversion.quality = value;
				await context.plugin.saveSettings();
			}
		);
	}

	if (conversion.outputFormat === "PNG") {
		rows(container).field(
			"MODAL_COLOR_DEPTH",
			undefined,
			{ type: "slider", min: 0, max: 1, step: 0.1 },
			() => conversion.colorDepth,
			async (value) => {
				conversion.colorDepth = value;
				await context.plugin.saveSettings();
			}
		);
	}

	if (["PNGQUANT", "AVIF"].includes(conversion.outputFormat)) {
		rows(container).field(
			"SETTING_USE_DIRECT_VAULT_PATH",
			"SETTING_USE_DIRECT_VAULT_PATH_DESC",
			{ type: "toggle" },
			() => tools.useSystemPathForBinary,
			async (value) => {
				tools.useSystemPathForBinary = value;
				await context.plugin.saveSettings();
			}
		);
	}

	if (conversion.outputFormat === "PNGQUANT") {
		rows(container).field(
			"MODAL_PNGQUANT_PATH",
			undefined,
			{ type: "text" },
			() => tools.pngquantExecutablePath,
			async (value) => {
				tools.pngquantExecutablePath = value;
				await context.plugin.saveSettings();
			}
		);
		rows(container).field(
			"MODAL_PNGQUANT_QUALITY",
			undefined,
			{ type: "text" },
			() => tools.pngquantQuality,
			async (value) => {
				tools.pngquantQuality = value;
				await context.plugin.saveSettings();
			}
		);
	}

	if (conversion.outputFormat === "AVIF") {
		const activeEncoder = getActiveAvifEncoder(tools);
		const encoderConfig = activeEncoder
			? AVIF_ENCODER_CONFIGS[activeEncoder]
			: AVIF_ENCODER_CONFIGS["libaom-av1"];

		rows(container).custom("MODAL_FFMPEG_PATH", undefined, (row) => {
			row.setTooltip(t("TOOLTIP_FFMPEG_PATH"))
				.addText((text) =>
					text.setValue(tools.ffmpegExecutablePath).onChange(async (value) => {
						const previousPath = normalizeExecutablePath(tools.ffmpegExecutablePath);
						const nextPath = normalizeExecutablePath(value);
						if (previousPath !== nextPath) {
							ImageProcessor.clearAvifEncoderCache(previousPath);
							tools.ffmpegDetectedEncoder = undefined;
							tools.ffmpegDetectedEncoderPath = undefined;
						}
						tools.ffmpegExecutablePath = value;
						await context.plugin.saveSettings();
					})
				)
				.addExtraButton((button) => {
					button
						.setIcon("search")
						.setTooltip(t("BUTTON_FIND_FFMPEG"))
						.onClick(async () => {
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
						});
				})
				.then((setting) => addInfoIcon(setting, t("TOOLTIP_FFMPEG_PATH")));
		});

		rows(container).custom("MODAL_AVIF_ENCODER", undefined, (row) => {
			row.setDesc(
				activeEncoder ? t("DESC_AVIF_ENCODER_CURRENT", [activeEncoder]) : t("DESC_AVIF_ENCODER_DETECTION")
			).addExtraButton((button) => {
				button
					.setIcon("cpu")
					.setTooltip(t("BUTTON_DETECT_ENCODER"))
					.onClick(async () => {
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
					});
			});
		});

		rows(container).custom("MODAL_FFMPEG_CRF", undefined, (row) => {
			row.setDesc(t("DESC_FFMPEG_CRF_RANGE", [encoderConfig.crfMin, encoderConfig.crfMax])).addSlider(
				(slider) =>
					slider
						.setLimits(encoderConfig.crfMin, encoderConfig.crfMax, 1)
						.setValue(Math.max(encoderConfig.crfMin, Math.min(encoderConfig.crfMax, tools.ffmpegCrf)))
						.setDynamicTooltip()
						.onChange(async (value) => {
							tools.ffmpegCrf = value;
							await context.plugin.saveSettings();
						})
			);
		});
		rows(container).custom("MODAL_FFMPEG_PRESET", undefined, (row) => {
			row.addDropdown((dropdown) => {
				getAvifPresetOptions(activeEncoder, tools.ffmpegPreset).forEach((option) =>
					dropdown.addOption(option, option)
				);
				dropdown.setValue(tools.ffmpegPreset).onChange(async (value) => {
					tools.ffmpegPreset = value;
					await context.plugin.saveSettings();
				});
			});
		});
	}

	renderResizeFields(container, conversion, context);

	rows(container).custom("LABEL_SKIP_CONVERSION_PATTERNS", undefined, (row) => {
		row.addText((text) => {
			text.setValue(conversion.skipConversionPatterns || "").onChange(async (value) => {
				conversion.skipConversionPatterns = value;
				await context.plugin.saveSettings();
			});
			text.inputEl.setAttr("spellcheck", "false");
		});
	});

	rows(container).field(
		"LABEL_MINIMUM_SAVINGS",
		undefined,
		{ type: "text" },
		() => String(conversion.minimumCompressionSavingsInKB),
		async (value) => {
			conversion.minimumCompressionSavingsInKB = parseInt(value, 10) || 0;
			await context.plugin.saveSettings();
		}
	);
}

function renderResizeFields(
	container: Target,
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
	rows(container).field(
		"SETTING_RESIZE_MODE",
		undefined,
		{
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
		() => conversion.resizeMode,
		async (value) => {
			conversion.resizeMode = value as ResizeMode;
			await context.plugin.saveSettings();
			context.refreshDisplay();
		}
	);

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

	rows(container).field(
		"MODAL_ENLARGE_REDUCE",
		undefined,
		{
			type: "dropdown",
			options: {
				Always: t("OPTION_ALWAYS"),
				Reduce: t("OPTION_REDUCE"),
				Enlarge: t("OPTION_ENLARGE"),
				Auto: t("OPTION_AUTO")
			}
		},
		() => conversion.enlargeOrReduce,
		async (value) => {
			conversion.enlargeOrReduce = value as EnlargeReduce;
			await context.plugin.saveSettings();
		}
	);

	rows(container).field(
		"MODAL_LABEL_ALLOW_LARGER",
		undefined,
		{ type: "toggle" },
		() => conversion.allowLargerFiles,
		async (value) => {
			conversion.allowLargerFiles = value;
			await context.plugin.saveSettings();
		}
	);
}

export function renderLink(container: Target, context: RenderContext): void {
	const link = context.plugin.settings.localProcessing.link;

	rows(container).field(
		"TAB_LINK_FORMAT",
		undefined,
		{ type: "dropdown", options: { wikilink: t("OPTION_WIKILINK"), markdown: t("OPTION_MARKDOWN") } },
		() => link.linkFormat,
		async (value) => {
			link.linkFormat = value as any;
			await context.plugin.saveSettings();
		}
	);

	rows(container).field(
		"LABEL_PATH_FORMAT",
		undefined,
		{
			type: "dropdown",
			options: {
				shortest: t("OPTION_PATH_SHORTEST"),
				relative: t("OPTION_RELATIVE"),
				absolute: t("OPTION_ABSOLUTE")
			}
		},
		() => link.pathFormat,
		async (value) => {
			link.pathFormat = value as any;
			await context.plugin.saveSettings();
			context.refreshDisplay();
		}
	);

	if (link.pathFormat === "relative") {
		rows(container).field(
			"LABEL_PREPEND_CURRENT_DIR",
			"LABEL_PREPEND_CURRENT_DIR_DESC",
			{ type: "toggle" },
			() => link.prependCurrentDir,
			async (value) => {
				link.prependCurrentDir = value;
				await context.plugin.saveSettings();
			}
		);
	}
}

export function renderEmbedResize(container: Target, context: RenderContext): void {
	const resize = context.plugin.settings.localProcessing.embedResize;
	const hasConfigurableSize = !["none", "original-width", "original-height"].includes(resize.resizeDimension);

	rows(container).field(
		"SETTING_EMBED_SIZE",
		"SETTING_EMBED_SIZE_DESC",
		{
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
		() => resize.resizeDimension,
		async (value) => {
			resize.resizeDimension = value as ResizeDimension;
			await context.plugin.saveSettings();
			context.refreshDisplay();
		}
	);

	if (hasConfigurableSize) {
		rows(container).field(
			"LABEL_RESIZE_UNITS",
			"LABEL_RESIZE_UNITS_DESC",
			{ type: "dropdown", options: { pixels: t("OPTION_PIXELS"), percentage: t("OPTION_PERCENTAGE") } },
			() => resize.resizeUnits,
			async (value) => {
				resize.resizeUnits = value as ResizeUnits;
				await context.plugin.saveSettings();
				context.refreshDisplay();
			}
		);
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
		rows(container).field(
			"MODAL_LABEL_SCALE_MODE",
			undefined,
			{
				type: "dropdown",
				options: { auto: t("OPTION_AUTO"), reduce: t("OPTION_REDUCE"), enlarge: t("OPTION_ENLARGE") }
			},
			() => resize.resizeScaleMode,
			async (value) => {
				resize.resizeScaleMode = value as ResizeScaleMode;
				await context.plugin.saveSettings();
			}
		);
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
	container: Target,
	name: string,
	read: () => number | undefined,
	onChange: (value: number) => Promise<void>,
	unit?: string
): void {
	rows(container).custom(name, undefined, (row) => {
		const value = read();
		if (unit) row.setName(t(name as Parameters<typeof t>[0]) + " (" + unit + ")");
		row.addText((text) => {
			text.setValue(value === undefined ? "" : String(value)).onChange(async (rawValue) => {
				await onChange(parseInt(rawValue, 10) || 0);
			});
			text.inputEl.setAttr("spellcheck", "false");
		});
	});
}
