import { afterEach, describe, expect, it, vi } from "vitest";
import { ExcalidrawBridge } from "../../../../src/drawing/excalidraw/ExcalidrawBridge";
import { fakeApp, fakeTFile } from "../../../factories/obsidian";

describe("ExcalidrawBridge", () => {
    afterEach(() => {
        delete (window as Window & { ExcalidrawAutomate?: unknown }).ExcalidrawAutomate;
    });

    it("renders two different saved regions with the original note path and frees each API", async () => {
        const file = fakeTFile({path:"drawings/Canvas.excalidraw.md"});
        const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        svg.setAttribute("id", "Detail");
        const png = new Blob([new Uint8Array([137,80,78,71,13,10,26,10])]);
        const render = vi.fn().mockResolvedValueOnce({kind:"png",png,file})
            .mockResolvedValueOnce({kind:"svg",svg,file})
            .mockResolvedValueOnce({kind:"markdown",file})
            .mockResolvedValueOnce({kind:"png",png,file:fakeTFile()});
        const destroy = vi.fn();
        (window as any).ExcalidrawAutomate = {getAPI:()=>({renderMarkdownDrawingEmbed:render,destroy})};
        const api = new ExcalidrawBridge(fakeApp() as any);
        const path = "notes/page.md", a = "![[Canvas#^frame=Top|200]]", b = "![[Canvas#^frame=Detail]]";
        expect((await api.renderEmbed(file,a,path,"png",document)).byteLength).toBe(8);
        expect(new TextDecoder().decode(await api.renderEmbed(file,b,path,"svg",document))).toContain("Detail");
        expect(render).toHaveBeenNthCalledWith(1,a,{sourcePath:path,format:"png",document});
        expect(render).toHaveBeenNthCalledWith(2,b,{sourcePath:path,format:"svg",document});
        await expect(api.renderEmbed(file,b,path,"png",document)).rejects.toThrow(/Markdown/);
        await expect(api.renderEmbed(file,b,path,"png",document)).rejects.toThrow();
        expect(destroy).toHaveBeenCalledTimes(4);
        (window as any).ExcalidrawAutomate = {getAPI:()=>({})};
        await expect(api.renderEmbed(file,a,path,"png",document)).rejects.toThrow(/Excalidraw/);
    });

    it("reports a missing optional plugin without touching Vault state", () => {
        const bridge = new ExcalidrawBridge(fakeApp() as any);

        expect(bridge.probe()).toMatchObject({
            available: false,
            canRecognize: false,
            canCreate: false,
            reason: "missing"
        });
    });

    it("probes each capability and destroys only the isolated API instance", () => {
        const destroy = vi.fn();
        const rootDestroy = vi.fn();
        (window as any).ExcalidrawAutomate = {
            destroy: rootDestroy,
            getAPI: vi.fn(() => ({
                verifyMinimumPluginVersion: vi.fn(() => true),
                isExcalidrawFile: vi.fn(() => true),
                create: vi.fn(),
                getListOfTemplateFiles: vi.fn(() => []),
                destroy
            }))
        };
        const bridge = new ExcalidrawBridge(fakeApp() as any);

        expect(bridge.probe()).toMatchObject({
            available: true,
            canRecognize: true,
            canCreate: true,
            canListTemplates: true,
            canCreateSvgPreview: true,
            reason: "ready"
        });
        expect(destroy).toHaveBeenCalledOnce();
        expect(rootDestroy).not.toHaveBeenCalled();
    });

    it("keeps recognition available when the installed API is too old for silent creation", () => {
        (window as any).ExcalidrawAutomate = {
            getAPI: () => ({
                verifyMinimumPluginVersion: () => false,
                isExcalidrawFile: () => true,
                create: vi.fn(),
                destroy: vi.fn()
            })
        };

        expect(new ExcalidrawBridge(fakeApp() as any).probe()).toMatchObject({
            canRecognize: true,
            canCreate: false,
            reason: "outdated"
        });
    });

    it("passes the safe create contract and accepts the upstream path as-is", async () => {
        const create = vi.fn(async () => "drawings/Actual-2.excalidraw.md");
        const destroy = vi.fn();
        (window as any).ExcalidrawAutomate = {
            getAPI: () => ({
                verifyMinimumPluginVersion: () => true,
                isExcalidrawFile: () => true,
                create,
                destroy
            })
        };
        const bridge = new ExcalidrawBridge(fakeApp() as any);

        await expect(bridge.create({
            filename: "Planned",
            foldername: "drawings",
            silent: true
        })).resolves.toBe("drawings/Actual-2.excalidraw.md");
        expect(create).toHaveBeenCalledWith({
            filename: "Planned",
            foldername: "drawings",
            silent: true
        });
        expect(destroy).toHaveBeenCalledOnce();
    });

    it("creates and disposes a fresh API for each file recognition", () => {
        const first = vi.fn();
        const second = vi.fn();
        let calls = 0;
        (window as any).ExcalidrawAutomate = {
            getAPI: () => ({
                isExcalidrawFile: () => true,
                destroy: calls++ === 0 ? first : second
            })
        };
        const bridge = new ExcalidrawBridge(fakeApp() as any);
        const file = fakeTFile({ path: "Drawing.excalidraw.md" });

        expect(bridge.isExcalidrawFile(file)).toBe(true);
        expect(bridge.isExcalidrawFile(file)).toBe(true);
        expect(first).toHaveBeenCalledOnce();
        expect(second).toHaveBeenCalledOnce();
    });

});
