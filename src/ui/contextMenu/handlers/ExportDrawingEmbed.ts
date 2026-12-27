import { Notice } from "obsidian";
import type ImageConverterPlugin from "../../../main";
import { ExcalidrawBridge } from "../../../drawing/excalidraw/ExcalidrawBridge";
import { t } from "../../../lang/helpers";
import type { ImageContextMenuContext } from "../types";

export async function exportDrawingEmbed(plugin: ImageConverterPlugin, context: ImageContextMenuContext,
    format: "png" | "svg"): Promise<void> {
    try {
        const file = context.localFile;
        const owner = context.viewContext;
        if (!owner || !file || context.resolution !== "resolved") throw new Error(t("EXCALIDRAW_EXPORT_UNRESOLVED"));
        const { match, editor, view } = owner;
        const path = owner.file.path;
        const drawingPath = file.path;
        const source = editor.getValue();
        const current = () => view.file === owner.file && view.editor === editor && owner.file.path === path
            && file.path === drawingPath && editor.getValue() === source
            && source.slice(match.descriptor.index, match.descriptor.index + match.linkText.length) === match.linkText;
        if (!current() || (await plugin.app.vault.read(owner.file)).replace(/\r\n/g, "\n") !== source) {
            throw new Error(t("EXCALIDRAW_EXPORT_UNRESOLVED"));
        }
        const data = await new ExcalidrawBridge(plugin.app).renderEmbed(
            file, match.linkText, path, format, context.ownerDocument
        );
        if (!current()) throw new Error(t("EXCALIDRAW_EXPORT_UNRESOLVED"));
        const copy = await plugin.folderAndFilenameManagement.createUniqueBinary(file.parent?.path ?? "/",
            file.basename.replace(/\.excalidraw$/i, "") + "-export." + format, data, "increment");
        if (!copy) throw new Error(t("EDIT_COPY_FAILED"));
        new Notice(t("EXCALIDRAW_EXPORTED", [copy.path]));
    } catch (error) {
        new Notice(error instanceof Error ? error.message : t("EXCALIDRAW_EXPORT_UNRESOLVED"));
    }
}
