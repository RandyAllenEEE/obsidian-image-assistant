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
    it.each(["Only here", "Overwrite original"])("respects the explicit %s choice when the index is unavailable", async choice => {
        const { save, editor, original, plugin } = fixture();
        plugin.referenceIndexService.inspectLocalFile.mockRejectedValueOnce(new Error("offline"));
        const open = vi.spyOn(Modal.prototype, "open").mockImplementation(function(this: Modal) {
            const buttons = Array.from(this.contentEl.querySelectorAll("button"));
            const button = buttons.find(node => node.textContent === choice);
            expect(button).toBeDefined();
            button!.click();
            this.onClose();
        });
        try {
            const options = await save.prepare(false, new ArrayBuffer(10), () => true);
            expect(await options?.beforeWrite?.()).toBe(true);
            if (choice === "Only here") {
                await options!.writeCopy!();
                expect(editor.getValue()).toBe(original.replace(/pic\.png(?=[^|]*$)/, "pic-edit.png"));
            } else {
                expect(options?.writeCopy).toBeUndefined();
                expect(editor.getValue()).toBe(original);
                editor.replaceRange("typing", { ch: 0 }, { ch: 0 });
                expect(await options?.beforeWrite?.()).toBe(false);
            }
        } finally { open.mockRestore(); }
    });

    it("keeps concurrent edits when the note changes during copy creation", async () => {
        const { save, editor, view, original, plugin } = fixture();
        const options = await save.prepare(true, new ArrayBuffer(5), () => true);
        const create = plugin.folderAndFilenameManagement.createUniqueBinary;
        create.mockImplementationOnce(async () => {
            editor.replaceRange("new text ", { ch: 0 }, { ch: 0 });
            return fakeTFile({ path: "assets/pic-edit-1.png" });
        });
        await expect(options!.writeCopy!()).rejects.toThrow("assets/pic-edit-1.png");
        expect(editor.getValue()).toBe("new text " + original);
        expect(view.save).not.toHaveBeenCalled();
    });

    it("cannot silently overwrite with incomplete coverage or when no link is selected", async () => {
        const { plugin, snapshot, ctx, save } = fixture();
        snapshot.uncertainFiles = ["another.md"];
        expect(isOnlyOccurrence(snapshot, ctx)).toBe(false);
        const unbound = new ImageEditSave(plugin as any, null, fakeTFile({ path: "assets/pic.png" }));
        const open = vi.spyOn(Modal.prototype, "open").mockImplementation(function(this: Modal) {
            expect(this.contentEl.textContent).not.toContain("Only here");
            this.onClose();
        });
        try {
            expect(await unbound.prepare(false, new ArrayBuffer(2), () => true)).toBeNull();
            expect(open).toHaveBeenCalledOnce();
            expect(await save.prepare(false, new ArrayBuffer(2), () => false)).toBeNull();
            expect(open).toHaveBeenCalledOnce();
        } finally { open.mockRestore(); }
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
