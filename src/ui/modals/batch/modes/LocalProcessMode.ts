import { App, Setting, TFile, TFolder } from "obsidian";
import ImageConverterPlugin from "../../../../main";
import { BatchTask, BatchItemResult, BatchResult, BatchScope, BatchTaskDiscoveryResult } from "../../../../types/BatchTypes";
import { captureBatchOptions, type BatchConversionOptions } from "../../../../local/batch/SingleImageProcessor";
import { IBatchMode, ReviewAction } from "./IBatchMode";
import { t } from "../../../../lang/helpers";
import { ImageFileCollector } from "../../../../utils/batch/ImageFileCollector";
import { BatchScopeResolver } from "../../../../utils/batch/BatchScopeResolver";
import { isProtectedDrawingFile } from "../../../../drawing/DrawingFileSemantics";

export class LocalProcessMode implements IBatchMode {
    id = "local_process" as const;
    name = t("BATCH_MODE_LOCAL");

    constructor(
        private app: App,
        private plugin: ImageConverterPlugin,
        private target: TFile | TFolder | null,
        private scope: BatchScope
    ) { }

    private rows: Setting[] = [];
    private disabled = false;
    private options?: BatchConversionOptions;

    private addRow(container: HTMLElement) {
        const row = new Setting(container);
        this.rows.push(row);
        return row;
    }

    setDisabled(disabled: boolean) {
        this.disabled = disabled;
        this.rows.forEach(row => row.setDisabled(disabled));
    }

    async prepareExecution() {
        this.options = captureBatchOptions(this.plugin.settings);
        return true;
    }

    renderSettings(container: HTMLElement, refreshTasks?: () => void): void {
        this.rows = [];
        const option = this.plugin.settings.operationDefaults.batchLocal;

        this.addRow(container)
            .setName(t("BATCH_SETTING_TARGET_FORMAT"))
            .addDropdown(dropdown => {
                dropdown.addOption('disabled', t("BATCH_FORMAT_ORIGINAL"));
                dropdown.addOption('webp', 'WebP');
                dropdown.addOption('jpg', 'JPG');
                dropdown.addOption('png', 'PNG');
                dropdown.setValue(option.convertTo === "Original" ? "disabled" : option.convertTo)
                    .onChange(async (value) => {
                        if (this.disabled) return;
                        option.convertTo = value;
                        refreshTasks?.();
                        await this.plugin.saveSettings();
                    });
            });

        this.addRow(container)
            .setName(t("BATCH_SETTING_QUALITY"))
            .setDesc(t("BATCH_SETTING_QUALITY_DESC"))
            .addSlider(slider => {
                slider.setLimits(10, 100, 5)
                    .setValue(option.quality * 100)
                    .setDynamicTooltip()
                    .onChange(async (value) => {
                        if (this.disabled) return;
                        option.quality = value / 100;
                        await this.plugin.saveSettings();
                    });
            });

        this.addRow(container)
            .setName(t("BATCH_SETTING_RESIZE"))
            .addDropdown(dropdown => {
                dropdown
                    .addOption('None', t("SETTING_RESIZE_NONE"))
                    .addOption('Fit', t("OPTION_RESIZE_FIT"))
                    .addOption('Fill', t("OPTION_RESIZE_FILL"))
                    .addOption('LongestEdge', t("OPTION_RESIZE_LONGEST"))
                    .addOption('ShortestEdge', t("OPTION_RESIZE_SHORTEST"))
                    .addOption('Width', t("OPTION_RESIZE_WIDTH"))
                    .addOption('Height', t("OPTION_RESIZE_HEIGHT"))
                    .setValue(option.resizeMode)
                    .onChange(async (value) => {
                        if (this.disabled) return;
                        option.resizeMode = value;
                        container.empty();
                        this.renderSettings(container, refreshTasks);
                        await this.plugin.saveSettings();
                    });
            });

        if (["Fit", "Fill", "Width"].includes(option.resizeMode)) {
            this.addNumberSetting(container, t("LABEL_WIDTH"), option.desiredWidth, async value => {
                option.desiredWidth = value;
                await this.plugin.saveSettings();
            });
        }

        if (["Fit", "Fill", "Height"].includes(option.resizeMode)) {
            this.addNumberSetting(container, t("LABEL_HEIGHT"), option.desiredHeight, async value => {
                option.desiredHeight = value;
                await this.plugin.saveSettings();
            });
        }

        if (["LongestEdge", "ShortestEdge"].includes(option.resizeMode)) {
            this.addNumberSetting(
                container,
                option.resizeMode === "LongestEdge" ? t("MODAL_DESIRED_LONG") : t("MODAL_DESIRED_SHORT"),
                option.desiredLength,
                async value => {
                    option.desiredLength = value;
                    await this.plugin.saveSettings();
                }
            );
        }

        if (option.resizeMode !== "None") {
            this.addRow(container)
                .setName(t("MODAL_ENLARGE_REDUCE"))
                .addDropdown(dropdown => {
                    dropdown
                        .addOption("Always", t("OPTION_ALWAYS"))
                        .addOption("Reduce", t("OPTION_REDUCE"))
                        .addOption("Enlarge", t("OPTION_ENLARGE"))
                        .addOption("Auto", t("OPTION_AUTO"))
                        .setValue(option.enlargeOrReduce)
                        .onChange(async value => {
                            if (this.disabled) return;
                            option.enlargeOrReduce = value as any;
                            await this.plugin.saveSettings();
                        });
                });
        }

        this.addRow(container)
            .setName(t("SETTING_SKIP_FORMATS"))
            .setDesc(t("SETTING_SKIP_FORMATS_DESC"))
            .addText(text => {
                text.setValue(option.skipFormats)
                    .onChange(async value => {
                        if (this.disabled) return;
                        option.skipFormats = value;
                        refreshTasks?.();
                        await this.plugin.saveSettings();
                    });
                text.inputEl.setAttr('spellcheck', 'false');
            });

        this.addRow(container)
            .setName(t("SETTING_SKIP_TARGET"))
            .setDesc(t("SETTING_SKIP_TARGET_DESC"))
            .addToggle(toggle => toggle.setValue(option.skipImagesInTargetFormat).onChange(async value => {
                if (this.disabled) return;
                option.skipImagesInTargetFormat = value;
                refreshTasks?.();
                await this.plugin.saveSettings();
            }));
        this.setDisabled(this.disabled);
    }

    private addNumberSetting(container: HTMLElement, name: string, value: number, onChange: (value: number) => Promise<void>): void {
        this.addRow(container)
            .setName(name)
            .addText(text => {
                text.setValue(String(value))
                    .onChange(async rawValue => {
                        if (this.disabled) return;
                        await onChange(parseInt(rawValue, 10) || 0);
                    });
                text.inputEl.setAttr('spellcheck', 'false');
            });
    }

    async loadTasks(): Promise<BatchTaskDiscoveryResult> {
        const tasks: BatchTask[] = [];
        const filter = { ...this.plugin.settings.operationDefaults.batchLocal };
        const resolver = new BatchScopeResolver(this.app, this.plugin);
        const discovery = await resolver.collectLocalAssets(this.scope, this.target);
        const files = this.filterProcessableFiles(
            discovery.items,
            resolver.getImageCollector(), filter
        );

        for (const file of files) {
            tasks.push({
                id: file.path,
                name: file.name,
                path: file.path,
                source: file,
                selected: true,
                status: 'pending'
            });
        }
        return {
            tasks,
            complete: discovery.complete,
            failedFiles: [...discovery.failedFiles],
            uncertainFiles: [...discovery.uncertainFiles]
        };
    }

    private filterProcessableFiles(files: TFile[], collector: ImageFileCollector, filter = this.plugin.settings.operationDefaults.batchLocal): TFile[] {
        const {
            convertTo,
            skipFormats: batchSkipFormats,
            skipImagesInTargetFormat
        } = filter;
        const isKeepOriginalFormat = convertTo === 'disabled' || convertTo === 'Original';
        const skipFormats = collector.parseSkipFormats(batchSkipFormats);

        return files.filter(file =>
            !isProtectedDrawingFile(this.plugin, file) && collector.shouldProcessImage(
                file,
                isKeepOriginalFormat,
                convertTo,
                skipFormats,
                skipImagesInTargetFormat
            )
        );
    }

    async processTask(task: BatchTask): Promise<BatchItemResult> {
        try {
            const file = task.source as TFile;
            if (typeof this.plugin.batchImageProcessor.processFile === "function") {
                return await this.plugin.batchImageProcessor.processFile(file, this.options);
            }
            const result = await this.plugin.batchImageProcessor.batchProcess([file], this.options);
            return result.successful[0] ?? result.skipped[0] ?? result.failed[0]
                ?? { status: "failed", success: false, item: file, error: t("MSG_UNKNOWN_ERROR") };
        } catch (e) {
            return {
                status: "failed",
                success: false,
                item: task.source as TFile,
                error: e instanceof Error ? e.message : String(e)
            };
        }
    }

    getReviewActions(): ReviewAction[] {
        return [
            { id: "done", label: t("BATCH_DONE"), style: 'primary' }
        ];
    }

    async handleReviewAction(action: string, result: BatchResult): Promise<void> {
        // No special action for local process review, just close
    }
}
