import * as obsidian from "obsidian";
import { moment as obsidianMoment } from 'obsidian';
import en from './locale/en';
import zhCN from './locale/zh-cn';

const localeMap: { [key: string]: Partial<typeof en> } = {
    'en': en,
    'zh-cn': zhCN,
};

function interfaceLanguage(): string {
    try {
        const api = obsidian as typeof obsidian & { getLanguage?: () => string };
        const language = api.getLanguage?.();
        if (language) return language;
    } catch {
        // Older Obsidian versions may not expose the language API.
    }
    try {
        return globalThis.localStorage?.getItem("language") || "";
    } catch {
        return "";
    }
}

export function getLocale(): string {
    const language = interfaceLanguage();
    if (language) return language;
    try {
        const windowMoment = (globalThis as any).window?.moment;
        if (typeof windowMoment?.locale === 'function') {
            return windowMoment.locale();
        }
    } catch {
        // Fall through to Obsidian's exported moment.
    }

    try {
        if (typeof obsidianMoment?.locale === 'function') {
            return obsidianMoment.locale();
        }
    } catch {
        // Fall through to English.
    }

    return 'en';
}

export function t(str: keyof typeof en, vars?: any[]): string {
    const locale = getLocale();
    const currentLocale = /^zh(?:[-_]|$)/i.test(locale) ? 'zh-cn' : 'en';
    const dict = localeMap[currentLocale];
    let result: string = str;
    if (dict && (dict as any)[str]) {
        result = (dict as any)[str];
    } else {
        result = (en as any)[str] || str;
    }

    if (vars && vars.length > 0) {
        vars.forEach((v, i) => {
            result = result.replace(`{${i}}`, v);
        });
    }
    return result;
}
