import { renderSectionInHost } from "./nativeSettings";
import { describe, expect, it, vi } from "vitest";
import { renderOCRSettingsSection } from "../../../src/settings/OCRSettingsSection";
import { DEFAULT_SETTINGS } from "../../../src/settings/defaults";

describe("OCRSettingsSection", () => {
    it("hides providers and secrets when OCR is disabled", () => {
        const settings = structuredClone(DEFAULT_SETTINGS);
        settings.ocrSettings.enabled = false;
        const plugin = {
            app: {},
            settings,
            saveSettings: vi.fn(async () => undefined)
        } as any;
        const container = document.createElement("div");

        renderSectionInHost(renderOCRSettingsSection)(container, plugin, vi.fn());

        expect(container.textContent).not.toContain("LaTeX provider");
        expect(container.querySelectorAll('input[type="checkbox"]')).toHaveLength(1);
    });

    it("exposes Pix2Tex and Texify Basic Auth through Secret Storage controls", async () => {
        const settings = structuredClone(DEFAULT_SETTINGS);
        settings.ocrSettings.pix2tex.passwordSecretId = "pix-password";
        settings.ocrSettings.texify.passwordSecretId = "tex-password";
        const plugin = {
            app: { secretStorage: { getSecret: vi.fn(), setSecret: vi.fn(), listSecrets: vi.fn(() => []) } },
            settings,
            saveSettings: vi.fn(async () => undefined)
        } as any;
        const container = document.createElement("div");

        renderSectionInHost(renderOCRSettingsSection)(
            container,
            plugin,
            vi.fn()
        );

        const usernames = container.querySelectorAll<HTMLElement>('[data-setting-name="Username"]');
        const passwords = container.querySelectorAll<HTMLElement>('[data-setting-name="Password"]');
        expect(usernames).toHaveLength(2);
        expect(passwords).toHaveLength(2);
        expect(Array.from(passwords).map(setting =>
            setting.querySelector<HTMLInputElement>('input[type="password"]')?.value
        )).toEqual(["pix-password", "tex-password"]);

        const pixUsername = usernames[0].querySelector<HTMLInputElement>("input")!;
        pixUsername.value = "pix-user";
        pixUsername.dispatchEvent(new Event("change"));
        const texPassword = passwords[1].querySelector<HTMLInputElement>("input")!;
        texPassword.value = "new-tex-secret-id";
        texPassword.dispatchEvent(new Event("change"));
        await Promise.resolve();

        expect(settings.ocrSettings.pix2tex.username).toBe("pix-user");
        expect(settings.ocrSettings.texify.passwordSecretId).toBe("new-tex-secret-id");
        expect(plugin.saveSettings).toHaveBeenCalledTimes(2);
    });
    it("validates numeric limits and binds all six OCR secrets by ID", async () => {
        const settings = structuredClone(DEFAULT_SETTINGS);
        settings.ocrSettings.enabled = true;
        const plugin = { app: {}, settings, saveSettings: vi.fn() } as any;
        const container = document.createElement("div");
        const tree = renderSectionInHost(renderOCRSettingsSection)(container, plugin, vi.fn());
        expect(Array.from(tree.bindings.values()).filter(b => b.path?.endsWith("SecretId"))).toHaveLength(6);
        const binding = Array.from(tree.bindings.values()).find(b => b.path === "ocrSettings.aiModel.maxTokens")!;
        const old = binding.read();
        for (const value of ["12x", -1, 0, 1.5, Infinity, NaN]) await binding.write(value);
        expect(binding.read()).toBe(old);
        expect(plugin.saveSettings).not.toHaveBeenCalled();
        await binding.write(4097);
        expect(settings.ocrSettings.aiModel.maxTokens).toBe(4097);
    });
});
