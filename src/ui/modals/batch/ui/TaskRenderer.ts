import { ToggleComponent, Setting } from "obsidian";
import { BatchDiscoveryDiagnostics, BatchTask } from "../../../../types/BatchTypes";
import { t } from "../../../../lang/helpers";

export class TaskRenderer {
    private listScrollContainer: HTMLElement;

    private toggles: ToggleComponent[] = [];
    private disabled = false;

    setDisabled(disabled: boolean) {
        this.disabled = disabled;
        this.toggles.forEach(toggle => toggle.setDisabled(disabled));
    }

    public render(
        container: HTMLElement,
        tasks: BatchTask[],
        discovery?: BatchDiscoveryDiagnostics
    ): void {
        container.empty();
        this.toggles = [];

        if (discovery && !discovery.complete) {
            const warning = container.createDiv("batch-discovery-warning");
            warning.createEl("strong", { text: t("BATCH_DISCOVERY_INCOMPLETE") });
            const details = warning.createEl("details");
            details.createEl("summary", {
                text: t("BATCH_DISCOVERY_ISSUE_COUNT", [
                    (discovery.failedFiles.length + discovery.uncertainFiles.length).toString()
                ])
            });
            const list = details.createEl("ul");
            [...new Set([...discovery.failedFiles, ...discovery.uncertainFiles])]
                .forEach(message => list.createEl("li", { text: message }));
        }

        if (tasks.length === 0) {
            container.createDiv({ cls: "batch-empty", text: t("BATCH_NO_ITEMS") });
            return;
        }

        const listHeader = container.createDiv("batch-list-header");
        let masterToggle: ToggleComponent | undefined;

        new Setting(listHeader)
            .setName(t("BATCH_ITEMS_FOUND", [tasks.length.toString()]))
            .addToggle(toggle => {
                masterToggle = toggle;
                toggle
                    .setValue(tasks.every(t => t.selected))
                    .setTooltip(t("BATCH_SELECT_ALL_NONE"))
                    .onChange(val => {
                        if (this.disabled) return;
                        tasks.forEach(t => t.selected = val);
                        this.renderListItems(tasks, masterToggle);
                    });
            });

        const listScroll = container.createDiv("batch-list-scroll");
        this.listScrollContainer = listScroll;
        this.renderListItems(tasks, masterToggle);
    }

    private renderListItems(tasks: BatchTask[], masterToggle?: ToggleComponent) {
        this.listScrollContainer.empty();
        this.toggles = masterToggle ? [masterToggle.setDisabled(this.disabled)] : [];
        tasks.forEach(task => {
            const item = this.listScrollContainer.createDiv("batch-task-item");

            const toggle = new ToggleComponent(item).setValue(task.selected);
            this.toggles.push(toggle.setDisabled(this.disabled));
            toggle.toggleEl.setAttribute("aria-label", task.name);
            toggle.onChange(selected => {
                if (this.disabled) return;
                task.selected = selected;
                masterToggle?.setValue(tasks.every(t => t.selected));
            });

            const labelInfo = item.createDiv("batch-item-info");
            labelInfo.createDiv({ text: task.name, cls: "batch-item-name" });
            labelInfo.createDiv({ text: task.path, cls: "batch-item-path" });

            if (task.message) {
                labelInfo.createDiv({ text: task.message, cls: "batch-item-message" }); // e.g. "Found in Note A"
            }

            // Optional: Icon based on status?
            // if (task.status === 'success') setIcon(item, "check");
        });
    }
}
