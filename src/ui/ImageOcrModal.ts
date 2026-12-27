import { ButtonComponent, DropdownComponent, Modal, Notice, TextAreaComponent } from "obsidian";
import type ImageConverterPlugin from "../main";
import { t } from "../lang/helpers";
import { getLatexProvider, getMarkdownProvider } from "../ocr/providers";
import { isProtectedDrawingFile } from "../drawing/DrawingFileSemantics";
import { detectImageBinaryType } from "../utils/ImageBinaryType";
import type { ImageContextMenuContext } from "./contextMenu/types";

export function canRecognizeImage(plugin: ImageConverterPlugin, context: ImageContextMenuContext): boolean {
    const file = context.localFile;
    return !!plugin.settings.ocrSettings?.enabled && context.resolution === "resolved"
        && context.sourceKind === "local" && !!context.viewContext && !!file
        && /^(jpe?g|png|webp|bmp)$/i.test(file.extension)
        && !isProtectedDrawingFile(plugin, file);
}

export function animatedImage(data: ArrayBuffer, ext: string) {
    const view = new DataView(data);
    if (ext === "webp") {
        return view.byteLength > 20 && view.getUint32(12) === 0x56503858 && !!(view.getUint8(20) & 2);
    }
    if (ext === "png") {
        for (let i = 8; i + 8 <= view.byteLength; i += 12 + view.getUint32(i)) {
            const tag = view.getUint32(i+4);
            if (tag === 0x6163544c) return true;
            if (tag === 0x49444154) break;
        }
    }
    return false;
}

export class ImageOcrModal extends Modal {
    private closed = false;
    constructor(private readonly plugin: ImageConverterPlugin, private readonly context: ImageContextMenuContext) {
        super(plugin.app);
    }

    onOpen() {
        const { localFile: file, viewContext: owner } = this.context;
        if (!file || !owner || !canRecognizeImage(this.plugin, this.context)) {
            this.close();
            return;
        }
        const path = file.path, stamp = file.stat.mtime;
        const settings = structuredClone(this.plugin.settings.ocrSettings);
        const { editor, match } = owner;
        const source = editor.getValue();
        const valid = () => !this.closed && canRecognizeImage(this.plugin, this.context)
            && this.app.vault.getAbstractFileByPath(path) === file && file.stat.mtime === stamp
            && owner.view.file === owner.file && owner.view.editor === editor && editor.getValue() === source
            && editor.getLine(match.line).slice(match.start, match.end) === match.linkText
            && JSON.stringify(settings) === JSON.stringify(this.plugin.settings.ocrSettings);
        this.setTitle(t("MENU_OCR_IMAGE"));
        const mode = new DropdownComponent(this.contentEl)
            .addOptions({ latex: "LaTeX", markdown: "Markdown" }).setValue("latex");
        const info = this.contentEl.createEl("p");
        const preview = new TextAreaComponent(this.contentEl);
        preview.inputEl.rows = 8;
        preview.inputEl.style.width = "100%";
        const buttons = this.contentEl.createDiv("modal-button-container");
        const copy = new ButtonComponent(buttons).setButtonText(t("OCR_COPY_RESULT")).setDisabled(true)
            .onClick(async () => {
                try {
                    await navigator.clipboard.writeText(preview.getValue());
                    new Notice(t("OCR_COPIED"));
                } catch { preview.inputEl.select(); }
            });
        const update = () => {
            preview.setValue("");
            copy.setDisabled(true);
            const provider = mode.getValue() === "latex" ? settings.latexProvider : settings.markdownProvider;
            const url = provider === "Pix2Tex" ? settings.pix2tex.url : provider === "Texify" ? settings.texify.url
                : provider === "LLM" ? settings.aiModel.endpoint : "";
            let service = String(provider);
            if (url) {
                try { service += " (" + new URL(url).origin + ")"; } catch { /* provider validates the endpoint */ }
            }
            info.textContent = t("OCR_TARGET", [file.name, service]);
        };
        mode.onChange(update);
        update();
        let busy = false;
        const request = new ButtonComponent(buttons).setButtonText(t("OCR_REQUEST")).setCta().onClick(async () => {
            if (busy || this.closed) return;
            busy = true;
            request.setDisabled(true);
            mode.setDisabled(true);
            update();
            try {
                if (!valid()) throw new Error(t("OCR_INVALID"));
                const bytes = await this.app.vault.readBinary(file);
                const type = await detectImageBinaryType(bytes);
                if (!valid() || !type || type.ext !== file.extension.toLowerCase().replace("jpeg", "jpg")
                    || animatedImage(bytes, type.ext)) throw new Error(t("OCR_INVALID"));
                const provider = mode.getValue() === "latex"
                    ? getLatexProvider(this.app, true, settings)
                    : getMarkdownProvider(this.app, settings);
                const result = await provider.sendRequest(new Uint8Array(bytes));
                if (this.closed) return;
                if (!valid()) throw new Error(t("OCR_INVALID"));
                if (!result.trim()) throw new Error(t("OCR_EMPTY"));
                preview.setValue(result);
                copy.setDisabled(false);
            } catch (error) {
                if (!this.closed) new Notice(t("MSG_OCR_FAILED", [String(error)]));
            } finally {
                busy = false;
                if (!this.closed) {
                    request.setDisabled(false);
                    mode.setDisabled(false);
                }
            }
        });
    }

    onClose() {
        this.closed = true;
        this.contentEl.empty();
    }
}
