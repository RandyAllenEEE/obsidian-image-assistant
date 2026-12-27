import { assertValidDiagramXml } from "../DiagramFile";

export interface DiagramOperation {
    readonly operation: "add" | "update" | "delete";
    readonly cell_id: string;
    readonly new_xml?: string;
}

export interface DiagramPageContext {
    readonly index: number;
    readonly pageCount: number;
    readonly id: string;
    readonly name: string;
}

export function createDiagramFromCells(fragment: string, styles = new Map<string, string>()): string {
    const cells = parseCellFragment(fragment, styles);
    validateIncomingCells(cells, new Set(["0", "1"]));
    const document = new DOMParser().parseFromString(
        '<mxfile host="Image Assistant"><diagram id="image-assistant-ai" name="Page-1"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel></diagram></mxfile>',
        "application/xml"
    );
    const root = document.querySelector("root");
    if (!root) throw new Error("Unable to create diagram root.");
    for (const cell of cells) root.appendChild(document.importNode(cell, true));
    const result = new XMLSerializer().serializeToString(document);
    validateDiagramStructure(result);
    return result;
}

export function applyDiagramOperations(
    currentXml: string,
    operations: readonly DiagramOperation[],
    currentPage = 0,
    styles = new Map<string, string>()
): string {
    if (!Array.isArray(operations) || operations.length === 0) {
        throw new Error("edit_diagram requires at least one operation.");
    }
    if (operations.length > 1_000) throw new Error("Too many diagram operations.");
    const document = parseDiagram(currentXml);
    const root = requireRoot(document, currentPage);

    for (const operation of operations) {
        const id = operation.cell_id?.trim();
        if (!id) throw new Error("Diagram operation has an empty cell_id.");
        if (id === "0" || id === "1") throw new Error(`Root cell ${id} cannot be modified.`);
        const cells = getCellMap(root);
        if (operation.operation === "delete") {
            if (!cells.has(id)) throw new Error(`Cell ${id} does not exist.`);
            const deletion = new Set([id]);
            let changed = true;
            while (changed) {
                changed = false;
                for (const [cellId, cell] of cells) {
                    if (deletion.has(cellId)) continue;
                    const related = ["parent", "source", "target"]
                        .some(attribute => deletion.has(cell.getAttribute(attribute) ?? ""));
                    if (related) {
                        deletion.add(cellId);
                        changed = true;
                    }
                }
            }
            for (const deletedId of deletion) cells.get(deletedId)?.remove();
            continue;
        }
        if (operation.operation !== "add" && operation.operation !== "update") {
            throw new Error(`Unsupported diagram operation: ${String(operation.operation)}`);
        }
        const incoming = parseSingleCell(operation.new_xml ?? "", styles);
        if (incoming.getAttribute("id") !== id) {
            throw new Error(`new_xml id must match cell_id ${id}.`);
        }
        if (operation.operation === "add") {
            if (cells.has(id)) throw new Error(`Cell ${id} already exists.`);
            root.appendChild(document.importNode(incoming, true));
        } else {
            const existing = cells.get(id);
            if (!existing) throw new Error(`Cell ${id} does not exist.`);
            existing.replaceWith(document.importNode(incoming, true));
        }
    }

    const result = new XMLSerializer().serializeToString(document);
    validateDiagramStructure(result);
    return result;
}

export function getDiagramPageContext(xml: string, currentPage: number | null): DiagramPageContext {
    const document = parseDiagram(xml);
    const models = getModels(document);
    if (models.length > 1 && currentPage == null) throw new Error("Cannot identify the active Draw.io page.");
    const index = resolvePageIndex(models, currentPage ?? 0);
    const model = models[index];
    const diagram = model.closest("diagram");
    if (models.length > 1 && !diagram?.getAttribute("id")?.trim()) {
        throw new Error("Missing active Draw.io page ID.");
    }
    return {
        index,
        pageCount: models.length,
        id: diagram?.getAttribute("id")?.trim() || String(index),
        name: diagram?.getAttribute("name")?.trim() || `Page-${index + 1}`
    };
}

export function samePage(a: DiagramPageContext, b: DiagramPageContext): boolean {
    return a.id === b.id && a.index === b.index && a.name === b.name && a.pageCount === b.pageCount;
}

export function activePageXml(xml: string, page: DiagramPageContext): string {
    return new XMLSerializer().serializeToString(getModels(parseDiagram(xml))[page.index]);
}

/** Keep the document, page identity and page attributes. Replace just the selected root. */
export function redrawPage(xml: string, page: DiagramPageContext, fragment: string, styles: Map<string, string>): string {
    const doc = parseDiagram(xml);
    const replacement = requireRoot(parseDiagram(createDiagramFromCells(fragment, styles)), 0);
    const oldRoot = requireRoot(doc, page.index);
    oldRoot.parentNode!.replaceChild(doc.importNode(replacement, true), oldRoot);
    const result = new XMLSerializer().serializeToString(doc);
    validateDiagramStructure(result);
    return result;
}

/** Compare model data, ignoring XML formatting, attribute order and editor viewport changes. */
function signature(element: Element): unknown {
    const attributes = Array.from(element.attributes)
        .filter(a => element.localName !== "mxGraphModel" || (a.name !== "dx" && a.name !== "dy"))
        .map(a => [a.name, a.value]).sort(([a], [b]) => a.localeCompare(b));
    return [element.localName, attributes, Array.from(element.childNodes).map(child =>
        child.nodeType === 1 ? signature(child as Element) : child.textContent?.trim()).filter(Boolean)];
}

export function verifyPageEdit(before: string, after: string, page: DiagramPageContext, current: number | null): void {
    validateDiagramStructure(after);
    const oldModels = getModels(parseDiagram(before));
    const models = getModels(parseDiagram(after));
    if (!samePage(page, getDiagramPageContext(after, current)) || models.length !== oldModels.length) {
        throw new Error("The active Draw.io page changed or a page was lost.");
    }
    for (const [i, model] of oldModels.entries()) {
        if (i === page.index) continue;
        if (JSON.stringify(signature(model.closest("diagram") ?? model)) !==
            JSON.stringify(signature(models[i].closest("diagram") ?? models[i]))) {
            throw new Error("Next AI changed a different Draw.io page.");
        }
    }
}

// Only ask for a continuation when a tag/attribute or an element is still open.
// Well-formed but unsupported XML must get a normal validation error.
export function isCompleteCellFragment(value: string): boolean {
    const stack: string[] = [];
    let quote = "";
    let start = -1;
    for (let i = 0; i < value.length; i++) {
        const char = value[i];
        if (quote) {
            if (char === quote) quote = "";
        } else if (char === "<") start = i;
        else if (start >= 0 && (char === '"' || char === "'")) quote = char;
        else if (start >= 0 && char === ">") {
            const tag = value.slice(start + 1, i).trim();
            if (tag.startsWith("/")) {
                if (stack.pop() !== tag.slice(1)) return true;
            } else if (!tag.endsWith("/")) stack.push(tag.split(/\s/, 1)[0]);
            start = -1;
        }
    }
    return start < 0 && stack.length === 0;
}

export function validateDiagramStructure(xml: string): void {
    assertValidDiagramXml(xml);
    const document = parseDiagram(xml);
    const models = getModels(document);
    const pageIds = new Set<string>();
    for (const [pageIndex, model] of models.entries()) {
        const diagram = model.closest("diagram");
        const pageId = diagram?.getAttribute("id")?.trim();
        if (pageId) {
            if (pageIds.has(pageId)) throw new Error(`Duplicate diagram page id: ${pageId}.`);
            pageIds.add(pageId);
        }
        const root = model.querySelector(":scope > root") ?? model.querySelector("root");
        if (!root) throw new Error(`Diagram page ${pageIndex + 1} has no root element.`);
        const cells = getCellMap(root);
        if (!cells.has("0") || !cells.has("1")) {
            throw new Error(`Diagram page ${pageIndex + 1} requires root cells 0 and 1.`);
        }
        if (cells.get("1")?.getAttribute("parent") !== "0") {
            throw new Error(`Diagram page ${pageIndex + 1} root cell 1 must have parent 0.`);
        }
        for (const [id, cell] of cells) {
            if (id === "0") continue;
            const parent = cell.getAttribute("parent");
            if (!parent || !cells.has(parent)) throw new Error(`Cell ${id} has an invalid parent.`);
            const ancestors = new Set([id]);
            let ancestorId: string | null = parent;
            while (ancestorId && ancestorId !== "0") {
                if (ancestors.has(ancestorId)) throw new Error(`Cell ${id} has a cyclic parent chain.`);
                ancestors.add(ancestorId);
                ancestorId = cells.get(ancestorId)?.getAttribute("parent") ?? null;
            }
            for (const attribute of ["source", "target"] as const) {
                const reference = cell.getAttribute(attribute);
                if (reference && !cells.has(reference)) {
                    throw new Error(`Cell ${id} has an invalid ${attribute} reference.`);
                }
            }
        }
    }
}

function parseDiagram(xml: string): XMLDocument {
    const document = new DOMParser().parseFromString(xml, "application/xml");
    if (document.querySelector("parsererror")) throw new Error("Diagram XML is malformed.");
    if (!document.querySelector("mxGraphModel")) throw new Error("Diagram has no mxGraphModel.");
    return document;
}

function requireRoot(document: XMLDocument, currentPage: number): Element {
    const models = getModels(document);
    const model = models[resolvePageIndex(models, currentPage)];
    const root = model.querySelector(":scope > root") ?? model.querySelector("root");
    if (!root) throw new Error("Diagram has no root element.");
    return root;
}

function getModels(document: XMLDocument): Element[] {
    const models = Array.from(document.querySelectorAll("mxGraphModel"));
    if (models.length === 0 && document.documentElement.localName === "mxGraphModel") {
        models.push(document.documentElement);
    }
    if (models.length === 0) throw new Error("Diagram has no mxGraphModel.");
    const pages = Array.from(document.querySelectorAll("diagram"));
    if (pages.length && (models.length !== pages.length || models.some((model, i) => model.parentElement !== pages[i]))) {
        throw new Error("Every diagram page must contain one uncompressed model.");
    }
    return models;
}

function resolvePageIndex(models: readonly Element[], currentPage: number): number {
    if (!Number.isSafeInteger(currentPage) || currentPage < 0 || currentPage >= models.length) {
        throw new Error(`Current Draw.io page ${currentPage + 1} is unavailable.`);
    }
    return currentPage;
}

function getCellMap(scope: ParentNode): Map<string, Element> {
    const map = new Map<string, Element>();
    for (const cell of Array.from(scope.querySelectorAll("mxCell"))) {
        const id = cell.getAttribute("id")?.trim();
        if (!id) throw new Error("Every mxCell must have an id.");
        if (map.has(id)) throw new Error(`Duplicate mxCell id: ${id}.`);
        map.set(id, cell);
    }
    return map;
}

function parseCellFragment(fragment: string, styles: Map<string, string>): Element[] {
    const document = new DOMParser().parseFromString('<fragment>' + fragment + '</fragment>', "application/xml");
    if (document.querySelector("parsererror")) throw new Error("mxCell fragment is incomplete or malformed.");
    if (Array.from(document.documentElement.childNodes).some(node =>
        node.nodeType !== 1 && node.textContent?.trim())) throw new Error("Unexpected text in mxCell fragment.");
    const elements = Array.from(document.documentElement.children);
    const cells: Element[] = [];
    for (const el of elements) {
        if (el.tagName === "mxStyle" && !cells.length) {
            const name = el.getAttribute("name")?.trim();
            if (!name || /[;=]/.test(name) || !el.hasAttribute("value")) throw new Error("Invalid mxStyle.");
            styles.set(name, el.getAttribute("value")!);
            continue;
        }
        if (el.tagName !== "mxCell" || el.querySelector("mxCell")) throw new Error("Provide only sibling mxCell elements.");
        const edge = el.hasAttribute("source") || el.hasAttribute("target") || el.getAttribute("edge") === "1";
        const compact = ["x", "y", "w", "h"].some(key => el.hasAttribute(key)) ||
            (edge && !el.hasAttribute("edge"));
        const parts = (el.getAttribute("style") ?? "").split(";").filter(Boolean);
        if (compact || parts.some(name => styles.has(name))) {
            const expanded = parts.map(name => styles.get(name) ?? name).join(";");
            if (expanded.length > 64000) throw new Error("Expanded cell style too large.");
            el.setAttribute("style", "html=1;whiteSpace=wrap;" + expanded + ";");
        }
        if (compact) {
            if (!el.hasAttribute("parent")) el.setAttribute("parent", "1");
            el.setAttribute(edge ? "edge" : "vertex", "1");
            const geometry = el.querySelector("mxGeometry") ?? el.appendChild(document.createElement("mxGeometry"));
            geometry.setAttribute("as", "geometry");
            if (edge) geometry.setAttribute("relative", "1");
            else for (const [key, attr] of Object.entries({ x: "x", y: "y", w: "width", h: "height" })) {
                const raw = el.getAttribute(key);
                if (!raw?.trim() || !Number.isFinite(Number(raw)) || ((key === "w" || key === "h") && Number(raw) <= 0)) throw new Error("Invalid compact shape geometry.");
                geometry.setAttribute(attr, raw);
                el.removeAttribute(key);
            }
        }
        cells.push(el);
    }
    if (!cells.length) throw new Error("Expected at least one mxCell.");
    return cells;
}

function parseSingleCell(value: string, styles: Map<string, string>): Element {
    const cells = parseCellFragment(value, new Map(styles));
    if (cells.length !== 1) throw new Error("new_xml must contain exactly one mxCell.");
    return cells[0];
}

function validateIncomingCells(cells: Element[], existing: Set<string>): void {
    const incoming = new Set<string>();
    for (const cell of cells) {
        const id = cell.getAttribute("id")?.trim();
        if (!id) throw new Error("Every mxCell must have an id.");
        if (id === "0" || id === "1") throw new Error("Do not include root cells 0 or 1.");
        if (existing.has(id) || incoming.has(id)) throw new Error(`Duplicate mxCell id: ${id}.`);
        incoming.add(id);
    }
    const available = new Set([...existing, ...incoming]);
    for (const cell of cells) {
        const id = cell.getAttribute("id")!;
        const parent = cell.getAttribute("parent");
        if (!parent || !available.has(parent)) throw new Error(`Cell ${id} has an invalid parent.`);
        for (const attribute of ["source", "target"] as const) {
            const reference = cell.getAttribute(attribute);
            if (reference && !available.has(reference)) {
                throw new Error(`Cell ${id} has an invalid ${attribute} reference.`);
            }
        }
    }
}
