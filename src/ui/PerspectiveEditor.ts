import { type App, ButtonComponent, Modal, Notice } from "obsidian";
import { t } from "../lang/helpers";
import { projection, warp, type Point, type Projection, type Rect } from "./PerspectiveGeometry";

export class PerspectiveEditor extends Modal {
    private frame = 0;
    private closed = false;

    constructor(
        app: App,
        private readonly source: HTMLCanvasElement,
        private readonly ratio: number | null,
        private readonly apply: (canvas: HTMLCanvasElement, selection: Rect) => void,
        private readonly release: () => void
    ) { super(app); }

    onOpen() {
        this.setTitle(t("PERSPECTIVE_TITLE"));
        this.modalEl.addClass("ia-perspective");
        this.contentEl.createEl("p", { text: t("PERSPECTIVE_HELP") });
        const row = this.contentEl.createDiv("ia-perspective-panels");
        const input = row.createEl("canvas");
        const preview = row.createEl("canvas");
        const info = this.contentEl.createEl("p");
        const buttons = this.contentEl.createDiv("modal-button-container");
        const win = this.contentEl.ownerDocument.defaultView!;
        const { width, height } = this.source;
        const pixels = this.source.getContext("2d")!.getImageData(0, 0, width, height);
        const scale = Math.min(4, 1000/Math.max(width,height));
        input.width = Math.max(1, Math.round(width*scale));
        input.height = Math.max(1, Math.round(height*scale));
        const initial = () => [[0.1,0.1],[0.9,0.1],[0.9,0.9],[0.1,0.9]]
            .map(([x,y]) => ({ x: width*x, y: height*y }));
        let points = initial();
        let drag = -1, busy = false;
        const render = (canvas: HTMLCanvasElement, plan: Projection, size: number) => {
            canvas.width = Math.max(1, Math.round(plan.width*size));
            canvas.height = Math.max(1, Math.round(plan.height*size));
            const ctx = canvas.getContext("2d")!;
            const result = ctx.createImageData(canvas.width, canvas.height);
            warp(pixels, result, plan);
            ctx.putImageData(result, 0, 0);
        };
        const refresh = () => {
            this.frame = 0;
            const ctx = input.getContext("2d")!;
            ctx.clearRect(0, 0, input.width, input.height);
            ctx.drawImage(this.source, 0, 0, input.width, input.height);
            const plan = projection(points, width, height, this.ratio);
            const radius = 8 * input.width / Math.max(1, input.getBoundingClientRect().width);
            const draw = (p: Point) => ({ x: p.x*input.width/width, y: p.y*input.height/height });
            ctx.strokeStyle = plan ? "#00b6ff" : "#ff503c";
            ctx.fillStyle = "white";
            ctx.lineWidth = radius/3;
            ctx.beginPath();
            for (const {x,y} of points.map(draw)) ctx.lineTo(x,y);
            ctx.closePath();
            ctx.stroke();
            for (const {x,y} of points.map(draw)) {
                ctx.beginPath();
                ctx.arc(x, y, radius, 0, 2*Math.PI);
                ctx.fill();
                ctx.stroke();
            }
            apply.setDisabled(!plan || busy);
            if (!plan) {
                preview.width = 1;
                info.textContent = t("PERSPECTIVE_INVALID");
                return;
            }
            const size = Math.min(1, 650/Math.max(plan.width, plan.height));
            render(preview, plan, size);
            const {left, top, width: w, height: h} = plan.selection;
            const out = preview.getContext("2d")!;
            out.strokeStyle = "#00b6ff";
            out.lineWidth = 2;
            out.strokeRect(left*size, top*size, w*size, h*size);
            info.textContent = w + " × " + h + " px";
        };
        const schedule = () => {
            if (!this.frame) this.frame = win.requestAnimationFrame(refresh);
        };
        input.onpointerdown = event => {
            if (busy || drag >= 0) return;
            const rect = input.getBoundingClientRect();
            const distances = points.map(p => Math.hypot(event.clientX-rect.left-p.x*rect.width/width,
                event.clientY-rect.top-p.y*rect.height/height));
            if (Math.min(...distances) > 36) return;
            drag = distances.indexOf(Math.min(...distances));
            input.setPointerCapture(event.pointerId);
        };
        input.onpointermove = event => {
            if (drag < 0 || busy || !input.hasPointerCapture(event.pointerId)) return;
            const rect = input.getBoundingClientRect();
            points[drag] = {
                x: Math.max(0, Math.min(width, width*(event.clientX-rect.left)/rect.width)),
                y: Math.max(0, Math.min(height, height*(event.clientY-rect.top)/rect.height))
            };
            schedule();
        };
        input.onlostpointercapture = () => { drag = -1; };
        new ButtonComponent(buttons).setButtonText(t("BUTTON_CROP_RESET")).onClick(() => {
            if (!busy) { points = initial(); schedule(); }
        });
        new ButtonComponent(buttons).setButtonText(t("BUTTON_CANCEL")).onClick(() => this.close());
        const apply = new ButtonComponent(buttons).setButtonText(t("PERSPECTIVE_APPLY")).setCta().onClick(() => {
            const plan = projection(points, width, height, this.ratio);
            if (!plan || busy) return;
            busy = true;
            apply.setDisabled(true);
            try {
                const canvas = this.contentEl.ownerDocument.createElement("canvas");
                render(canvas, plan, 1);
                if (!this.closed) this.apply(canvas, plan.selection);
                this.close();
            } catch {
                new Notice(t("PERSPECTIVE_INVALID"));
                busy = false;
                apply.setDisabled(false);
            }
        });
        schedule();
    }

    onClose() {
        this.closed = true;
        this.release();
        this.contentEl.ownerDocument.defaultView?.cancelAnimationFrame(this.frame);
        this.contentEl.empty();
    }
}
