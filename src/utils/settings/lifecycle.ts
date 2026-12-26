import { Notice, type Plugin } from "obsidian";
import { SaveError, SaveQueue } from "./save-queue";
import { getLocale } from "../../lang/helpers";

function message(kind: "save" | "retry" | "apply" | "restored") {
  const zh = /^zh(?:[-_]|$)/i.test(getLocale());
  if (kind === "restored")
    return zh ? "提交失败，已撤销本次操作。" : "Could not save. This operation was reverted.";
  if (kind === "apply")
    return zh ? "应用设置时出错，请检查当前功能状态。" : "Could not apply settings. Check the feature state.";
  if (kind === "retry")
    return zh ? "设置重试保存失败，修改尚未写入。" : "Settings are still unsaved after retrying.";
  return zh
    ? "设置保存失败。下次修改或关闭设置时将重试。"
    : "Settings could not be saved. Will retry on edit or close.";
}

export function reportApplyError(error: unknown): void {
  if (!(error instanceof SaveError)) new Notice(message("apply"));
}

// A void event handler must observe rejections even when the host ignores its return value.
export function handleChange(action: () => unknown): void {
  try {
    void Promise.resolve(action()).catch(reportApplyError);
  } catch (error) {
    reportApplyError(error);
  }
}

export function settingsWriter<T>(
  owner: Plugin,
  snapshot: () => T,
  persist: (data: T) => Promise<void>,
  clone?: (data: T) => T
): SaveQueue<T> {
  return new SaveQueue(
    snapshot,
    persist,
    (retry, restored) => {
      new Notice(owner.manifest.name + " · " + message(restored ? "restored" : retry ? "retry" : "save"));
    },
    clone
  );
}

export function watchExit<T>(owner: Plugin, queue: SaveQueue<T>): void {
  owner.registerEvent(
    owner.app.workspace.on("quit", (tasks) => {
      // Obsidian shows its saving screen for any quit task, even a resolved promise.
      if (!queue.hasPendingChanges()) return;
      tasks.addPromise(queue.flush().catch(reportApplyError));
    })
  );
}

/** Preserve the callback type and handle errors from custom or legacy rows. */
export function observe<A extends unknown[]>(
  action: (...args: A) => Promise<void>
): (...args: A) => Promise<void> {
  return (...args) => action(...args).catch(reportApplyError);
}
