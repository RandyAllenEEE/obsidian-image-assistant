import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeApp, fakeTFile, fakeVault } from "../../../factories/obsidian";
import { ExcalidrawRenderedContextResolver } from "../../../../src/ui/contextMenu/utils/ExcalidrawRenderedContextResolver";
import { getImageSourceDescriptors } from "../../../../src/utils/MarkdownSourceContext";
import { exportDrawingEmbed } from "../../../../src/ui/contextMenu/handlers/ExportDrawingEmbed";

describe("saved Excalidraw region", () => {
    afterEach(() => { delete (window as any).ExcalidrawAutomate; });

    it("distinguishes two frames in reading mode and refuses ambiguous or unsaved ones", async () => {
        const file = fakeTFile({path:"Drawings/Flow.excalidraw.md"});
        const note = fakeTFile({path:"Notes/Topic.md"});
        const frame = (name: string) => "![[Drawings/Flow.excalidraw.md#^frame=" + name + "|350]]";
        const source = frame("First") + "\n" + frame("Second");
        const editor = {getValue:vi.fn(() => source)};
        const owner = {file:note,editor,view:{file:note,editor}};
        const viewResolver = {
            resolveElementOwner: () => owner,
            prepareEditor: () => ({descriptors:getImageSourceDescriptors(source),lineStarts:[0,frame("First").length+1]})
        };
        const vault = fakeVault({files:[file,note],fileContents:new Map([[note.path,source]])});
        const app = fakeApp({vault,metadataCache:{getFirstLinkpathDest:() => file}}) as any;
        const write = vi.fn().mockResolvedValue(fakeTFile({path:"Drawings/Flow-export.png"}));
        const plugin = {
            app,drawingModule:{inspectFile:()=>({providerId:"excalidraw",role:"source",file})},
            folderAndFilenameManagement:{createUniqueBinary:write}
        } as any;
        const render = vi.fn(async () => ({kind:"png",file,png:new Blob([new Uint8Array([137,80,78,71,13,10,26,10])])}));
        (window as any).ExcalidrawAutomate = {getAPI:()=>({renderMarkdownDrawingEmbed:render})};
        const resolver = new ExcalidrawRenderedContextResolver(app,plugin,viewResolver as any);
        const root = document.createElement("div");
        root.className = "markdown-preview-view";
        const img = root.appendChild(document.createElement("img"));
        img.className = "excalidraw-embedded-img";
        img.setAttribute("fileSource",file.path);
        const ambiguous = resolver.resolve(img)!;
        expect(ambiguous.resolution).toBe("unresolved");
        await exportDrawingEmbed(plugin,ambiguous,"png");
        expect(render).not.toHaveBeenCalled();
        img.setAttribute("fileSource",file.path+"#^frame=Second");
        const ctx = resolver.resolve(img)!;
        expect(ctx.viewContext?.match.linkText).toBe(frame("Second"));
        await exportDrawingEmbed(plugin,ctx,"png");
        expect(render).toHaveBeenCalledWith(frame("Second"),expect.objectContaining({sourcePath:note.path}));
        expect(write).toHaveBeenCalledWith("Drawings","Flow-export.png",expect.any(ArrayBuffer),"increment");
        editor.getValue.mockReturnValue("changed");
        await exportDrawingEmbed(plugin,ctx,"png");
        expect(write).toHaveBeenCalledOnce();
        expect(vault.modifyBinary).not.toHaveBeenCalled();
    });
});
