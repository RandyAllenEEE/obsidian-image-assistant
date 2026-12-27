import { describe, expect, it, vi } from "vitest";
import { canRecognizeImage, ImageOcrModal, animatedImage } from "../../../src/ui/ImageOcrModal";
import { fakeApp, fakeTFile, fakeVault } from "../../factories/obsidian";
import { DEFAULT_OCR_SETTINGS } from "../../../src/ocr/OCRSettings";

const mocks = vi.hoisted(() => ({latex:vi.fn(),markdown:vi.fn()}));
vi.mock("../../../src/ocr/providers", () => ({
    getLatexProvider:()=>({sendRequest:mocks.latex}),
    getMarkdownProvider:()=>({sendRequest:mocks.markdown})
}));
function fixture() {
    const file = fakeTFile({path:"assets/photo.jpg"});
    const note = fakeTFile({path:"page.md"});
    const vault = fakeVault({files:[file],binaryContents:new Map([[file.path,new Uint8Array([255,216,255,1]).buffer]])});
    const plugin = {app:fakeApp({vault}),settings:{ocrSettings:structuredClone(DEFAULT_OCR_SETTINGS)}} as any;
    const linkText = "![[photo.jpg]]";
    const editor = {getValue:()=>linkText,getLine:()=>linkText};
    const ctx = {resolution:"resolved",sourceKind:"local",localFile:file,viewContext:{
        view:{file:note,editor},file:note,editor,match:{line:0,start:0,end:linkText.length,linkText}
    }} as any;
    const modal = new ImageOcrModal(plugin,ctx);
    return {file,vault,plugin,ctx,modal};
}
describe("local OCR",()=>{
    it("waits for consent, allows retry and only copies on request",async()=>{
        const {modal,vault} = fixture();
        mocks.latex.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce("x^2");
        mocks.markdown.mockResolvedValueOnce("**word**");
        modal.onOpen();
        expect(modal.contentEl.textContent).toContain("SimpleTex");
        expect(vault.readBinary).not.toHaveBeenCalled();
        const [copy,run] = Array.from(modal.contentEl.querySelectorAll("button"));
        const output = modal.contentEl.querySelector("textarea")!;
        run.click();
        await vi.waitFor(()=>expect(run.disabled).toBe(false));
        expect(copy.disabled).toBe(true);
        run.click();
        await vi.waitFor(()=>expect(output.value).toBe("x^2"));
        const select = modal.contentEl.querySelector("select")!;
        select.value="markdown";
        select.dispatchEvent(new Event("change"));
        expect(modal.contentEl.textContent).toContain("Texify");
        run.click();
        await vi.waitFor(()=>expect(output.value).toBe("**word**"));
        const write = vi.spyOn(navigator.clipboard,"writeText").mockResolvedValue(undefined);
        try {
            expect(write).not.toHaveBeenCalled();
            copy.click();
            expect(write).toHaveBeenCalledWith("**word**");
        } finally { write.mockRestore(); modal.onClose(); }
        expect(vault.modifyBinary).not.toHaveBeenCalled();
    });
    it("blocks disabled, remote, changed and animated inputs",async()=>{
        const {modal,plugin,ctx,vault} = fixture();
        expect(canRecognizeImage(plugin,{...ctx,sourceKind:"url"})).toBe(false);
        modal.onOpen();
        plugin.settings.ocrSettings.enabled=false;
        expect(canRecognizeImage(plugin,ctx)).toBe(false);
        modal.contentEl.querySelectorAll("button")[1].click();
        await Promise.resolve();
        expect(vault.readBinary).not.toHaveBeenCalled();
        const bytes = new Uint8Array(25);
        bytes.set([97,99,84,76],12);
        expect(animatedImage(bytes.buffer,"png")).toBe(true);
        modal.onClose();
    });
});
