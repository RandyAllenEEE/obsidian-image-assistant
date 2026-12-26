import { describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS } from "../../../src/settings/defaults";
import { renderNative } from "./nativeSettings";
import { ImageConverterSettingTab } from "../../../src/settings/ImageAssistantSettings";
import { renderFolder, renderFilename, renderConversion, renderLink, renderEmbedResize } from "../../../src/settings/sections/LocalProcessingSection";

type Tab = "folder" | "filename" | "conversion" | "linkformat" | "resize";

function makePlugin() {
    return {
        app: {},
        settings: structuredClone(DEFAULT_SETTINGS),
        saveSettings: vi.fn().mockResolvedValue(undefined),
        imageProcessor: { detectAvifEncoder: vi.fn().mockResolvedValue("libaom-av1") }
    } as any;
}

function render(plugin: any, activeTab: Tab, refreshDisplay = vi.fn()): HTMLElement {
    const container = document.createElement("div");
    const pages = { folder: renderFolder, filename: renderFilename, conversion: renderConversion,
        linkformat: renderLink, resize: renderEmbedResize };
    renderNative(container, fields => pages[activeTab](fields, { plugin, refreshDisplay }));
    return container;
}

async function exerciseControls(container: HTMLElement): Promise<void> {
    for (const select of container.querySelectorAll<HTMLSelectElement>("select")) {
        if (select.options.length > 1) select.selectedIndex = (select.selectedIndex + 1) % select.options.length;
        select.dispatchEvent(new Event("change", { bubbles: true }));
    }
    for (const input of container.querySelectorAll<HTMLInputElement>('input[type="text"]')) {
        input.value = input.value === "42" ? "43" : "42";
        input.dispatchEvent(new Event("change", { bubbles: true }));
    }
    for (const input of container.querySelectorAll<HTMLInputElement>('input[type="range"]')) {
        input.value = input.min || "1";
        input.dispatchEvent(new Event("input", { bubbles: true }));
    }
    for (const input of container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')) {
        input.checked = !input.checked;
        input.dispatchEvent(new Event("change", { bubbles: true }));
    }
    await Promise.resolve();
    await Promise.resolve();
}

describe("LocalProcessingSection", () => {
    it.each(["local", "disabled"])("exposes the five native subpages only in local mode (%s)", mode => {
        const plugin = makePlugin();
        plugin.settings.pasteHandling.mode = mode;
        const tab = new ImageConverterSettingTab(plugin.app, plugin);
        const page = tab.getSettingDefinitions()[0];
        if (!("items" in page) || page.type !== "page") throw new Error("Expected paste page");
        const subpages = page.items?.filter(item => "type" in item && item.type === "page");
        expect(subpages).toHaveLength(mode === "local" ? 5 : 0);
        expect(plugin.saveSettings).not.toHaveBeenCalled();
    });

    it("labels embed sizing as an insertion-time default owned separately from native resize", () => {
        const container = render(makePlugin(), "resize");

        expect(container.textContent).toContain("Initial size for new images");
        expect(container.textContent).toContain("Interactive resizing is handled by Obsidian");
    });

    it("renders and updates folder and filename settings", async () => {
        const plugin = makePlugin();
        for (const destinationType of ["DEFAULT", "SUBFOLDER", "CUSTOM"] as const) {
            plugin.settings.localProcessing.destination.type = destinationType;
            await exerciseControls(render(plugin, "folder"));
        }
        await exerciseControls(render(plugin, "filename"));

        expect(plugin.saveSettings).toHaveBeenCalled();
    });

    it("renders conversion controls for every supported conditional format", async () => {
        const plugin = makePlugin();
        const conversion = plugin.settings.localProcessing.conversion;
        const cases = [
            ["WEBP", "Fit"],
            ["PNG", "Fill"],
            ["PNGQUANT", "LongestEdge"],
            ["AVIF", "ShortestEdge"],
            ["ORIGINAL", "Width"]
        ] as const;

        for (const [format, resizeMode] of cases) {
            conversion.outputFormat = format;
            conversion.resizeMode = resizeMode;
            if (format === "AVIF") {
                plugin.settings.localProcessing.externalTools.ffmpegExecutablePath = "ffmpeg";
                plugin.settings.localProcessing.externalTools.ffmpegDetectedEncoder = "libsvtav1";
                plugin.settings.localProcessing.externalTools.ffmpegDetectedEncoderPath = "ffmpeg";
            }
            const container = render(plugin, "conversion");
            expect(container.querySelector("select")).toBeTruthy();
            await exerciseControls(container);
        }
    });

    it("renders link and every conditional embed-resize layout", async () => {
        const plugin = makePlugin();
        await exerciseControls(render(plugin, "linkformat"));

        for (const dimension of ["none", "both", "longest-edge", "shortest-edge"] as const) {
            plugin.settings.localProcessing.embedResize.resizeDimension = dimension;
            await exerciseControls(render(plugin, "resize"));
        }

        expect(plugin.saveSettings).toHaveBeenCalled();
    });

    it("makes insertion-size units explicit and refreshes labels when they change", async () => {
        const plugin = makePlugin();
        const resize = plugin.settings.localProcessing.embedResize;
        resize.resizeDimension = "width";
        resize.width = 500;
        resize.resizeUnits = "percentage";
        const refreshDisplay = vi.fn();
        const renderResize = () => {
            return render(plugin, "resize", refreshDisplay);
        };

        let container = renderResize();
        expect(container.textContent).toContain("Width (%)");
        expect(container.textContent).toContain("500 → |500");
        const unitSelect = Array.from(container.querySelectorAll<HTMLSelectElement>("select"))
            .find(select => Array.from(select.options).some(option => option.value === "percentage"))!;
        unitSelect.value = "pixels";
        unitSelect.dispatchEvent(new Event("change", { bubbles: true }));

        await vi.waitFor(() => expect(refreshDisplay).toHaveBeenCalledOnce());
        expect(resize.resizeUnits).toBe("pixels");
        container = renderResize();
        expect(container.textContent).toContain("Width (px)");

        resize.resizeDimension = "original-width";
        container = renderResize();
        expect(container.textContent).not.toContain("Units");
        expect(container.textContent).not.toContain("Scale mode");
    });

    it("shows the current-directory prefix only for relative paths and preserves its value", async () => {
        const plugin = makePlugin();
        plugin.settings.localProcessing.link.pathFormat = "shortest";
        plugin.settings.localProcessing.link.prependCurrentDir = true;
        const refreshDisplay = vi.fn();
        const renderLinkSettings = () => {
            return render(plugin, "linkformat", refreshDisplay);
        };
        const findPathSelect = (container: HTMLElement) => Array.from(
            container.querySelectorAll<HTMLSelectElement>("select")
        ).find(select => Array.from(select.options).some(option => option.value === "absolute"))!;

        let container = renderLinkSettings();
        expect(container.querySelectorAll('input[type="checkbox"]')).toHaveLength(0);

        const pathSelect = findPathSelect(container);
        pathSelect.value = "relative";
        pathSelect.dispatchEvent(new Event("change", { bubbles: true }));
        await vi.waitFor(() => expect(refreshDisplay).toHaveBeenCalledOnce());
        expect(plugin.settings.localProcessing.link.pathFormat).toBe("relative");
        expect(plugin.saveSettings).toHaveBeenCalled();

        container = renderLinkSettings();
        const prefixToggle = container.querySelector<HTMLInputElement>('input[type="checkbox"]');
        expect(prefixToggle?.checked).toBe(true);
        expect(container.textContent).toContain("./");
        expect(container.textContent).toContain("../");

        const absoluteSelect = findPathSelect(container);
        absoluteSelect.value = "absolute";
        absoluteSelect.dispatchEvent(new Event("change", { bubbles: true }));
        await vi.waitFor(() => expect(refreshDisplay).toHaveBeenCalledTimes(2));
        expect(plugin.settings.localProcessing.link.prependCurrentDir).toBe(true);
        expect(renderLinkSettings().querySelectorAll('input[type="checkbox"]')).toHaveLength(0);
    });
});
