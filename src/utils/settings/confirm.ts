import { ConfirmationModal, type App } from "obsidian";

export class ActionConfirmation extends ConfirmationModal {
  constructor(app: App, title: string, text: string | DocumentFragment, confirm: string, cancel: string,
    finish: (accepted: boolean) => void, signal?: AbortSignal) {
    super(app);
    let accepted = false;
    let settled = false;
    const close = () => this.close();
    this.setTitle(title).setContent(text);
    this.addButton(b => b.setButtonText(cancel).setCancel().setInitialFocus())
      .addButton(b => b.setButtonText(confirm).setDestructive().onClick(() => { accepted = true; }))
      .setCloseCallback(() => {
        if (settled) return;
        settled = true;
        signal?.removeEventListener("abort", close);
        finish(accepted && !signal?.aborted);
      });
    signal?.addEventListener("abort", close, { once: true });
  }
}

export function confirmAction(
  app: App, title: string, text: string | DocumentFragment, confirm: string, cancel: string, signal?: AbortSignal
): Promise<boolean> {
  if (signal?.aborted) return Promise.resolve(false);
  return new Promise(resolve => {
    new ActionConfirmation(app, title, text, confirm, cancel, resolve, signal).open();
  });
}
