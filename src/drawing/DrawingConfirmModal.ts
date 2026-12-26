import type { App } from "obsidian";
import { t } from "../lang/helpers";
import { confirmAction } from "../utils/settings/confirm";

export function confirmDrawingAction(
    app: App,
    title: string,
    message: string,
    signal?: AbortSignal
): Promise<boolean> {
    return confirmAction(app, title, message, t("DRAWING_CONFIRM_CONTINUE"), t("DRAWING_CONFIRM_CANCEL"), signal);
}
