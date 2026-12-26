import { Modal, Setting, ProgressBarComponent } from "obsidian";
import { t } from "../../lang/helpers";

export type ReferenceWorkflowProgressStage =
    | "index"
    | "verify"
    | "mutate"
    | "delete";

/** Small lifecycle surface shown while a reference workflow awaits I/O. */
export class ReferenceWorkflowProgressModal extends Modal {
    private stageEl: HTMLElement | null = null;
    private progress: ProgressBarComponent | null = null;
    private countEl: HTMLElement | null = null;
    private cancelButton: HTMLButtonElement | null = null;
    private cancelled = false;
    private locked = false;
    private completed = false;
    private readonly abortController = new AbortController();

    onOpen(): void {
        this.contentEl.empty();
        this.contentEl.createEl("h2", {
            text: t("REFERENCE_WORKFLOW_PROGRESS_TITLE")
        });
        this.stageEl = this.contentEl.createEl("p");
        this.countEl = this.contentEl.createEl("p");
        this.setStage("index");
        new Setting(this.contentEl).addButton(button => {
            button
                .setButtonText(t("BUTTON_CANCEL"))
                .onClick(() => this.close());
            this.cancelButton = button.buttonEl;
        });
    }

    onClose(): void {
        if (!this.completed && !this.locked) {
            this.cancelled = true;
            this.abortController.abort();
        }
        this.stageEl = null;
        this.progress = null;
        this.countEl = null;
        this.cancelButton = null;
        this.contentEl.empty();
    }

    close(): void {
        if (this.locked && !this.completed) return;
        super.close();
    }

    setStage(stage: ReferenceWorkflowProgressStage): void {
        if (this.stageEl) this.stageEl.setText(t(getStageKey(stage)));
    }

    lock(): void {
        this.locked = true;
        if (this.cancelButton) this.cancelButton.disabled = true;
    }

    setProgress(processed: number, total: number): void {
        if (!this.countEl) return;
        if (total > 0) {
            this.progress ??= new ProgressBarComponent(this.contentEl);
            this.progress.setValue(Math.max(0, Math.min(100, processed * 100 / total)));
        } else {
            this.progress?.setValue(0);
        }
        this.countEl.setText(total > 0
            ? t("REFERENCE_WORKFLOW_PROGRESS_COUNT", [
                processed.toString(),
                total.toString()
            ])
            : "");
    }

    get signal(): AbortSignal {
        return this.abortController.signal;
    }

    isCancelled(): boolean {
        return this.cancelled;
    }

    finish(): void {
        this.completed = true;
        this.close();
    }
}

function getStageKey(
    stage: ReferenceWorkflowProgressStage
): Parameters<typeof t>[0] {
    switch (stage) {
        case "index":
            return "REFERENCE_WORKFLOW_PROGRESS_INDEX";
        case "verify":
            return "REFERENCE_WORKFLOW_PROGRESS_VERIFY";
        case "mutate":
            return "REFERENCE_WORKFLOW_PROGRESS_MUTATE";
        case "delete":
            return "REFERENCE_WORKFLOW_PROGRESS_DELETE";
    }
}
