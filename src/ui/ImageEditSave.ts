import { ButtonComponent, Modal, type TFile } from "obsidian";
import type ImageConverterPlugin from "../main";
import { t } from "../lang/helpers";
import type { ImageViewContext } from "./contextMenu/utils/ImageViewContextResolver";
import type { ReferenceIndexSnapshot } from "../utils/ImageReferenceIndexService";
import { EditorRangeMutationTransaction } from "../utils/EditorRangeMutationTransaction";
import { LocalImageReferenceSerializer, parseImageReferenceSyntax } from "../utils/LocalImageReferenceSerializer";
import { LocalImageTargetResolver } from "../utils/LocalImageTargetResolver";
import { decodeTableLink, encodeTableLink } from "../utils/TableImageLink";
import type { ImageEditCommitRequest } from "../utils/ImageEditCommitService";

type Choice = "copy" | "overwrite" | "cancel";
type WriteOptions = Pick<ImageEditCommitRequest, "beforeWrite" | "writeCopy">;

function ask(plugin: ImageConverterPlugin, canCopy: boolean): Promise<Choice> {
    return new Promise(resolve => {
        const modal = new Modal(plugin.app);
        modal.setTitle(t("EDIT_SHARED"));
        modal.contentEl.createEl("p", { text: t("EDIT_SHARED_DESC") });
        const row = modal.contentEl.createDiv("modal-button-container");
        const button = (key: string, choice: Choice) => new ButtonComponent(row)
            .setButtonText(key).onClick(() => { resolve(choice); modal.close(); });
        if (canCopy) button(t("EDIT_ONLY_HERE"), "copy").setCta();
        button(t("EDIT_OVERWRITE"), "overwrite").setWarning();
        button(t("BUTTON_CANCEL"), "cancel");
        modal.onClose = () => resolve("cancel");
        modal.open();
    });
}

export function isOnlyOccurrence(snapshot: ReferenceIndexSnapshot, context: ImageViewContext): boolean {
    const [ref] = snapshot.markdown;
    const { match } = context;
    return snapshot.complete && !snapshot.uncertainFiles?.length && snapshot.referenceCount === 1 && !snapshot.canvas.length
        && snapshot.markdown.length === 1 && ref.file.path === context.file.path
        && ref.start === match.descriptor.index && ref.end === ref.start + match.linkText.length
        && ref.original === match.linkText;
}

/** Bind the clicked occurrence before the modal can outlive its editor. */
export class ImageEditSave {
    private readonly source?: string;
    private readonly path?: string;
    readonly canCopy: boolean;

    constructor(
        private readonly plugin: ImageConverterPlugin,
        private readonly context: ImageViewContext | null,
        private readonly file: TFile
    ) {
        this.source = context?.editor.getValue();
        this.path = context?.file.path;
        this.canCopy = !!context;
    }

    private isCurrent(): boolean {
        const ctx = this.context;
        if (!ctx) return true;
        const { file, view, editor, match } = ctx;
        if (file.path !== this.path || view.file !== file || view.editor !== editor
            || editor.getValue() !== this.source
            || editor.getLine(match.line).slice(match.start, match.end) !== match.linkText) return false;
        const parsed = this.parse();
        if (!parsed) return false;
        const target = new LocalImageTargetResolver(this.plugin.app)
            .resolve(parsed.path, file, { syntax: parsed.syntax });
        return target.status === "resolved" && target.file?.path === this.file.path;
    }

    private parse() {
        const match = this.context?.match;
        return match && parseImageReferenceSyntax(
            match.descriptor.tableCell ? decodeTableLink(match.linkText) : match.linkText
        );
    }

    async prepare(forceCopy: boolean, data: ArrayBuffer, active: () => boolean): Promise<WriteOptions | null> {
        const ctx = this.context;
        const index = this.plugin.referenceIndexService;
        const snapshot = !forceCopy && ctx && index
            ? await index.inspectLocalFile(this.file, { includeFencedCode: true }).catch(() => null)
            : null;
        if (!active()) return null;
        if (!this.isCurrent()) throw new Error(t("EDIT_SOURCE_MOVED"));
        if (snapshot && ctx && isOnlyOccurrence(snapshot, ctx)) {
            return { beforeWrite: async () => await index.isTokenCurrent(snapshot.token) && this.isCurrent() };
        }
        const choice = forceCopy ? "copy" : await ask(this.plugin, !!ctx);
        if (choice === "cancel" || !active()) return null;
        const beforeWrite = () => Promise.resolve(this.isCurrent());
        if (choice === "overwrite") return { beforeWrite };
        if (!ctx || !this.parse()) throw new Error(t("EDIT_SOURCE_MOVED"));
        return { beforeWrite, writeCopy: () => this.writeCopy(ctx, data) };
    }

    private async writeCopy(ctx: ImageViewContext, data: ArrayBuffer): Promise<void> {
        const { match, file } = ctx;
        const parsed = this.parse();
        if (!parsed) throw new Error(t("EDIT_SOURCE_MOVED"));
        const serializer = new LocalImageReferenceSerializer(this.plugin.app);
        const pathFormat = parsed.path.startsWith("/") ? "absolute"
            : parsed.path.startsWith(".") || (parsed.syntax === "markdown" && parsed.path.includes("/"))
                ? "relative" : "shortest";
        await serializer.preparePathFormat(pathFormat);
        if (!this.isCurrent()) throw new Error(t("EDIT_SOURCE_MOVED"));
        const copy = await this.plugin.folderAndFilenameManagement.createUniqueBinary(
            this.file.parent?.path ?? "/", this.file.basename + "-edit." + this.file.extension, data, "increment"
        );
        if (!copy) throw new Error(t("EDIT_COPY_FAILED"));
        try {
            if (!this.isCurrent()) throw new Error(t("EDIT_SOURCE_MOVED"));
            const replacement = serializer.serialize({
                target: copy, sourceFile: file, preserveWikiDirectory: true,
                settings: { linkFormat: parsed.syntax === "wiki" ? "wikilink" : "markdown",
                    pathFormat, prependCurrentDir: parsed.path.startsWith("./") },
                originalLink: match.descriptor.tableCell ? decodeTableLink(match.linkText) : match.linkText
            });
            const result = await new EditorRangeMutationTransaction().run(ctx, {
                line: match.line, start: match.start, end: match.end, expectedText: match.linkText,
                replacement: match.descriptor.tableCell ? encodeTableLink(replacement) : replacement
            });
            if (!result.saved) throw new Error(result.error ?? t("EDIT_SOURCE_MOVED"));
        } catch (error) {
            throw new Error(t("EDIT_COPY_RETAINED", [copy.path]) + " " + String(error));
        }
    }
}
