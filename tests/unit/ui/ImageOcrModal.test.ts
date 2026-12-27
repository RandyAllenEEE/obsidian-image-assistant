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
    it.each(["image", "note", "provider", "close"])("aborts before sending if %s changes while reading", async change => {
        const { modal, plugin, file, ctx, vault } = fixture();
        vi.mocked(vault.readBinary!).mockImplementationOnce(async () => {
            if (change === "image") file.stat.mtime++;
            if (change === "note") ctx.viewContext.editor.getValue = () => "another note";
            if (change === "provider") plugin.settings.ocrSettings.latexProvider = "LLM";
            if (change === "close") modal.onClose();
            return new Uint8Array([255, 216, 255, 1]).buffer;
        });
        modal.onOpen();
        const run = modal.contentEl.querySelectorAll("button")[1];
        run.click();
        await vi.waitFor(() => expect(run.disabled && modal.contentEl.childElementCount > 0).toBe(false));
        expect(vault.readBinary).toHaveBeenCalledOnce();
        expect(mocks.latex).not.toHaveBeenCalled();
        expect(mocks.markdown).not.toHaveBeenCalled();
        modal.onClose();
    });

    it("ignores a late response and suppresses duplicate requests", async () => {
        const { modal } = fixture();
        let finish!: (text: string) => void;
        const response = new Promise<string>(resolve => { finish = resolve; });
        mocks.latex.mockReturnValueOnce(response);
        modal.onOpen();
        const [copy, run] = Array.from(modal.contentEl.querySelectorAll("button"));
        const preview = modal.contentEl.querySelector("textarea")!;
        run.click();
        run.click();
        await vi.waitFor(() => expect(mocks.latex).toHaveBeenCalledOnce());
        modal.onClose();
        finish("late result");
        await response;
        expect(preview.value).toBe("");
        expect(copy.disabled).toBe(true);
        expect(modal.contentEl.childElementCount).toBe(0);
    });

    it("blocks animated WebP and ignores non-animation flags", () => {
        const bytes = new Uint8Array(30);
        bytes.set([86, 80, 56, 88], 12);
        bytes[20] = 0x10;
        expect(animatedImage(bytes.buffer, "webp")).toBe(false);
        bytes[20] |= 2;
        expect(animatedImage(bytes.buffer, "webp")).toBe(true);
        expect(animatedImage(bytes.slice(0, 20).buffer, "webp")).toBe(false);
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
