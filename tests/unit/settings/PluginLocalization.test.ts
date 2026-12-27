import { afterEach, describe, expect, it, vi } from "vitest";
import manifest from "../../../manifest.json";
import ImageConverterPlugin from "../../../src/main";
import en from "../../../src/lang/locale/en";
import zh from "../../../src/lang/locale/zh-cn";
import { ImageConverterSettingTab, localizePluginListing } from "../../../src/settings/ImageAssistantSettings";
import { DEFAULT_SETTINGS } from "../../../src/settings/defaults";
import { fakeApp } from "../../factories/obsidian";

const language = vi.hoisted(() => vi.fn<() => string>());
vi.mock("obsidian", async importOriginal => ({
    ...await importOriginal<typeof import("obsidian")>(),
    getLanguage: language
}));

function fixture() {
    const plugin = new ImageConverterPlugin(fakeApp() as any, { ...manifest });
    plugin.settings = structuredClone(DEFAULT_SETTINGS);
    const cleanup = vi.spyOn(plugin, "register");
    const tab = new ImageConverterSettingTab(plugin.app, plugin);
    localizePluginListing(plugin);
    return { plugin, tab, cleanup };
}

describe("native plugin settings labels", () => {
    afterEach(() => localStorage.removeItem("language"));

    it.each(["zh", "zh-CN", "zh_TW", "ZH-hant"])("localizes the tab and listing for %s before display", locale => {
        language.mockReturnValue(locale);
        localStorage.setItem("language", "en");
        const { plugin, tab, cleanup } = fixture();
        expect(tab.name).toBe("图像助手");
        expect(tab.getSettingDefinitions()[0]).toMatchObject({ type: "page", name: "图片处理" });
        expect(plugin.manifest).toEqual({ ...manifest, name: tab.name, description: zh.PLUGIN_DESCRIPTION });
        cleanup.mock.calls[0][0]();
        expect(plugin.manifest).toEqual(manifest);
    });

    it.each(["en", "de", "zhx"])("keeps release metadata unchanged for %s", locale => {
        language.mockReturnValue(locale);
        localStorage.setItem("language", "zh");
        const { plugin, tab, cleanup } = fixture();
        expect(tab.name).toBe(manifest.name);
        expect(en.PLUGIN_DESCRIPTION).toBe(manifest.description);
        expect(tab.getSettingDefinitions()[0]).toMatchObject({ type: "page", name: "Image Processing" });
        expect(plugin.manifest).toEqual(manifest);
        expect(cleanup).not.toHaveBeenCalled();
    });

    it("falls back to the stored language if the host language API fails", () => {
        language.mockImplementation(() => { throw Error("unavailable"); });
        localStorage.setItem("language", "zh");
        expect(fixture().tab.name).toBe("图像助手");
    });

    it("does not undo an unrelated metadata update during unload", () => {
        language.mockReturnValue("zh");
        const { plugin, cleanup } = fixture();
        plugin.manifest.description = "Updated externally";
        cleanup.mock.calls[0][0]();
        expect(plugin.manifest).toEqual({ ...manifest, description: "Updated externally" });
    });
});
