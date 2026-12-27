import { Modal } from "obsidian";
import { describe, expect, it, vi } from "vitest";
import { ImageEditSave, isOnlyOccurrence } from "../../../src/ui/ImageEditSave";
import { fakeApp, fakeTFile, fakeVault } from "../../factories/obsidian";

function fixture(link = '![caption|center|210](../assets/pic.png "title")', table = false) {
    const image = fakeTFile({path: "assets/pic.png"});
    const copy = fakeTFile({path: "assets/pic-edit.png"});
    const file = fakeTFile({path: "notes/page.md"});
    const vault = fakeVault({files:[file,image,copy]});
    const app = fakeApp({vault});
    const original = link + " | " + link;
    let source = original;
    const editor = {
        getValue: () => source, getLine: () => source, lineCount: () => 1,
        replaceRange: (value: string, from: {ch:number}, to: {ch:number}) => {
            source = source.slice(0,from.ch)+value+source.slice(to.ch);
        }
    };
    const start = original.lastIndexOf(link);
    const view = {file, editor, save: vi.fn().mockResolvedValue(undefined)};
    const ctx = {file,view,editor,match:{linkText:link, line:0,start,end:original.length,
        descriptor:{index:start,tableCell:table ? {column:1} : undefined}}} as any;
    const ref = {file, original:link,start,end:original.length};
    const snapshot = {referenceCount:1,complete:true,token:{},markdown:[ref],canvas:[]} as any;
    const plugin = {app,referenceIndexService:{
        inspectLocalFile: vi.fn().mockResolvedValue(snapshot), isTokenCurrent:vi.fn().mockResolvedValue(true)
    },folderAndFilenameManagement:{createUniqueBinary:vi.fn().mockResolvedValue(copy)}};
    return {vault,plugin,ctx,view,original,editor,snapshot,ref,save:new ImageEditSave(plugin as any,ctx,image)};
}
describe("smart image save", () => {
    it("requires exactly the clicked occurrence and rechecks the index generation", async () => {
        const {save,ctx,snapshot,ref,plugin} = fixture();
        const options = await save.prepare(false,new ArrayBuffer(1),()=>true);
        expect(options?.writeCopy).toBeUndefined();
        expect(await options?.beforeWrite?.()).toBe(true);
        plugin.referenceIndexService.isTokenCurrent.mockResolvedValue(false);
        expect(await options?.beforeWrite?.()).toBe(false);
        for (const change of [{complete:false},{canvas:[{}]},{markdown:[ref,ref]},
            {markdown:[{...ref,start:0}]},{referenceCount:2}]) {
            expect(isOnlyOccurrence({...snapshot,...change},ctx)).toBe(false);
        }
    });
    it("copies and changes just the selected occurrence including its original title", async () => {
        const {save,editor,view,vault} = fixture();
        const options = await save.prepare(true,new ArrayBuffer(10),()=>true);
        await options?.writeCopy?.();
        expect(editor.getValue()).toBe('![caption|center|210](../assets/pic.png "title") | ![caption|center|210](../assets/pic-edit.png "title")');
        expect(view.save).toHaveBeenCalledOnce();
        expect(vault.modifyBinary).not.toHaveBeenCalled();
    });
    it("retains escaped table separators when saving a wiki link", async () => {
        const link = "![[/assets/pic.png\\|caption\\|right\\|200]]";
        const {save,editor} = fixture(link,true);
        const options = await save.prepare(true,new ArrayBuffer(1),()=>true);
        await options?.writeCopy?.();
        expect(editor.getValue()).toBe(link+" | "+link.replace("pic.png","pic-edit.png"));
    });
    it("prompts when shared and returns without writing on dismissal", async () => {
        const {save,snapshot,plugin} = fixture();
        snapshot.referenceCount++;
        const open = vi.spyOn(Modal.prototype, "open").mockImplementation(function(this: Modal) {
            expect(this.contentEl.querySelectorAll("button")).toHaveLength(3);
            this.onClose();
        });
        try {
            expect(await save.prepare(false,new ArrayBuffer(1),()=>true)).toBeNull();
            expect(plugin.folderAndFilenameManagement.createUniqueBinary).not.toHaveBeenCalled();
        } finally { open.mockRestore(); }
    });
    it("preserves a concurrently edited note and reports a retained copy on save failure", async () => {
        const {save,editor,view,original} = fixture();
        const options = await save.prepare(true,new ArrayBuffer(1),()=>true);
        view.save.mockRejectedValueOnce(new Error("failed"));
        await expect(options!.writeCopy!()).rejects.toThrow(/pic-edit/);
        expect(editor.getValue()).toBe(original);
        editor.replaceRange("changed",{ch:0},{ch:0});
        expect(await options!.beforeWrite!()).toBe(false);
        await expect(save.prepare(true,new ArrayBuffer(1),()=>true)).rejects.toThrow();
    });
});
