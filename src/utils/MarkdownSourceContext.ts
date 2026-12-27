import type { Editor, EditorPosition } from "obsidian";
import { decodeTableLink } from "./TableImageLink";
import {
    getAllImageLinks,
    getAllReferenceLinks,
    type ImageLink,
    type ReferenceLink
} from './RegexPatterns';
import { pipeSyntaxParser, type PipeSyntaxData } from './PipeSyntaxParser';

export type MarkdownSourceContext =
    | 'prose'
    | 'callout'
    | 'admonition'
    | 'frontmatter'
    | 'fenced-code'
    | 'inline-code'
    | 'html-comment';

export interface MarkdownSourceScanOptions {
    includeFencedCode?: boolean;
    includeFrontmatter?: boolean;
    includeInlineCode?: boolean;
    includeHtmlComments?: boolean;
}

export interface ContextualImageLink extends ImageLink {
    context: MarkdownSourceContext;
}

export interface ContextualReferenceLink extends ReferenceLink {
    context: MarkdownSourceContext;
}

/**
 * A source-order image record shared by editor, renderer, and reference tools.
 * `ordinal` is stable within a document for identical normalized paths.
 */
export interface ImageSourceDescriptor extends ContextualImageLink {
    end: number;
    line: number;
    lineStart: number;
    lineEnd: number;
    ordinal: number;
    normalizedTarget: string;
    standalone: boolean;
    layoutScope: 'root' | 'semantic';
    pipeData: PipeSyntaxData | null;
    /** Coordinates in the rendered table (the delimiter row has no DOM row). */
    tableCell?: { headerLine: number; row: number; column: number };
    admonitionLine?: number;
}

interface SourceRange {
    from: number;
    to: number;
    context: MarkdownSourceContext;
}

interface FenceState {
    marker: '`' | '~';
    length: number;
    admonition: boolean;
}

interface FenceOpening extends FenceState {
    info: string;
}

interface LiteralScannerState {
    htmlComment: boolean;
    inlineBacktickLength: number | null;
}

export interface MarkdownSourceLexicalState {
    frontmatter: boolean;
    fence: {
        marker: '`' | '~';
        length: number;
        admonition: boolean;
    } | null;
    htmlComment: boolean;
    inlineBacktickLength: number | null;
    callout: boolean;
}

export interface MarkdownSourceLineState {
    line: number;
    from: number;
    to: number;
    text: string;
    context: MarkdownSourceContext;
    input: MarkdownSourceLexicalState;
    output: MarkdownSourceLexicalState;
    admonitionLine?: number;
    table?: { headerLine: number; row: number; cells: SourceCell[] };
}

interface SourceCell {
    from: number;
    to: number;
}

/** Split on the table's own separators, retaining source offsets for link edits. */
function tableCells(text: string): SourceCell[] {
    const cells: SourceCell[] = [];
    let from = text.match(/^(?:\s*>\s*)+/)?.[0].length ?? 0;
    let separators = 0;
    for (let i = from; i < text.length; i++) {
        if (text[i] === '\\') { i++; continue; }
        if (text[i] !== '|') continue;
        if (separators++ || text.slice(from, i).trim()) cells.push({ from, to: i });
        from = i + 1;
    }
    if (!separators) return [];
    if (text.slice(from).trim()) cells.push({ from, to: text.length });
    return cells;
}

function markTableRows(lines: MarkdownSourceLineState[]): void {
    for (let i = 1; i < lines.length; i++) {
        const delimiter = lines[i];
        const header = lines[i - 1];
        if (!delimiter.text.includes('|') || !/^[\s>:|-]+$/.test(delimiter.text)
            || header.context !== delimiter.context
            || !isMarkdownSourceContextIncluded(header.context)) continue;
        const columns = tableCells(delimiter.text);
        if (!columns.length || !columns.every(cell =>
            /^:?-+:?$/.test(delimiter.text.slice(cell.from, cell.to).trim()))) continue;
        const cells = tableCells(header.text);
        if (cells.length !== columns.length) continue;
        const headerLine = header.line;
        header.table = { headerLine, row: 0, cells };
        while (i + 1 < lines.length && lines[i + 1].context === header.context) {
            const next = lines[i + 1];
            const body = tableCells(next.text);
            if (!body.length) break;
            next.table = { headerLine, row: next.line - headerLine - 1, cells: body };
            i++;
        }
    }
}

export function isMarkdownTableCell(editor: Editor, { line, ch }: EditorPosition): boolean {
    if (typeof editor.getValue !== "function" || !editor.getLine(line)?.includes("|")) return false;
    const row = MarkdownSourceContextIndex.create(editor.getValue()).getLineStates()[line];
    return !!row?.table?.cells.some(cell => ch >= cell.from && ch <= cell.to);
}

const DEFAULT_SCAN_OPTIONS: Required<MarkdownSourceScanOptions> = {
    includeFencedCode: false,
    includeFrontmatter: false,
    includeInlineCode: false,
    includeHtmlComments: false
};

/**
 * Classifies Markdown offsets without changing the source text. Admonition
 * fences are treated as rendered Markdown while ordinary fences remain
 * source-only unless a caller explicitly opts into them.
 */
export class MarkdownSourceContextIndex {
    private constructor(
        private readonly baseRanges: SourceRange[],
        private readonly literalRanges: SourceRange[],
        private readonly lineStates: MarkdownSourceLineState[]
    ) { }

    static create(text: string): MarkdownSourceContextIndex {
        const baseRanges: SourceRange[] = [];
        const literalRanges: SourceRange[] = [];
        const lineStates: MarkdownSourceLineState[] = [];
        let fence: FenceState | null = null;
        let inFrontmatter = false;
        let literalState: LiteralScannerState = {
            htmlComment: false,
            inlineBacktickLength: null
        };
        let inCallout = false;
        let admonitionLine: number | undefined;
        let offset = 0;
        let lineNumber = 0;

        while (offset < text.length || (text.length === 0 && lineNumber === 0)) {
            const newline = text.indexOf('\n', offset);
            const fullEnd = newline >= 0 ? newline + 1 : text.length;
            const contentEnd = newline >= 0 && text[newline - 1] === '\r'
                ? newline - 1
                : newline >= 0 ? newline : text.length;
            const line = text.slice(offset, contentEnd);
            const rangeEnd = fullEnd;
            const normalizedLine = lineNumber === 0 ? line.replace(/^\uFEFF/, '') : line;
            const input = snapshotLexicalState(
                inFrontmatter,
                fence,
                literalState,
                inCallout
            );
            let lineContext: MarkdownSourceContext;

            if (lineNumber === 0 && normalizedLine.trim() === '---') {
                inFrontmatter = true;
                lineContext = 'frontmatter';
                baseRanges.push({ from: offset, to: rangeEnd, context: lineContext });
            } else if (inFrontmatter) {
                lineContext = 'frontmatter';
                baseRanges.push({ from: offset, to: rangeEnd, context: lineContext });
                if (/^\s*(?:---|\.\.\.)\s*$/.test(line)) {
                    inFrontmatter = false;
                }
            } else if (fence) {
                if (isFenceClosing(line, fence)) {
                    lineContext = 'fenced-code';
                    baseRanges.push({ from: offset, to: rangeEnd, context: lineContext });
                    fence = null;
                    literalState = { htmlComment: false, inlineBacktickLength: null };
                } else {
                    lineContext = fence.admonition
                        ? 'admonition'
                        : 'fenced-code';
                    baseRanges.push({ from: offset, to: rangeEnd, context: lineContext });
                    if (lineContext === 'admonition') {
                        literalState = scanLiteralRanges(
                            line,
                            offset,
                            literalState,
                            literalRanges
                        );
                    }
                }
            } else {
                if (inCallout && !isBlockquoteLine(line)) inCallout = false;
                if (isObsidianCalloutStart(line)) inCallout = true;

                const opening = !literalState.htmlComment && !literalState.inlineBacktickLength
                    ? parseFenceOpening(line)
                    : null;
                if (opening) {
                    fence = opening;
                    admonitionLine = opening.admonition ? lineNumber : undefined;
                    lineContext = 'fenced-code';
                    baseRanges.push({ from: offset, to: rangeEnd, context: lineContext });
                    literalState = { htmlComment: false, inlineBacktickLength: null };
                } else {
                    lineContext = inCallout && isBlockquoteLine(line)
                        ? 'callout'
                        : 'prose';
                    baseRanges.push({ from: offset, to: rangeEnd, context: lineContext });
                    literalState = scanLiteralRanges(
                        line,
                        offset,
                        literalState,
                        literalRanges
                    );
                }
            }

            lineStates.push({
                ...(lineContext === 'admonition' ? { admonitionLine } : {}),
                line: lineNumber,
                from: offset,
                to: rangeEnd,
                text: line,
                context: lineContext,
                input,
                output: snapshotLexicalState(
                    inFrontmatter,
                    fence,
                    literalState,
                    inCallout
                )
            });

            if (newline < 0) break;
            offset = fullEnd;
            lineNumber++;
        }

        markTableRows(lineStates);
        return new MarkdownSourceContextIndex(baseRanges, literalRanges, lineStates);
    }

    contextAt(from: number, to = from + 1): MarkdownSourceContext {
        const literal = findOverlappingRange(this.literalRanges, from, to);
        if (literal) return literal.context;

        return findContainingRange(this.baseRanges, from)?.context ?? 'prose';
    }

    includes(from: number, to: number, options: MarkdownSourceScanOptions = {}): boolean {
        return isMarkdownSourceContextIncluded(this.contextAt(from, to), options);
    }

    getLineStates(): readonly MarkdownSourceLineState[] {
        return this.lineStates;
    }
}

export function getContextualImageLinks(
    text: string,
    options: MarkdownSourceScanOptions = {}
): ContextualImageLink[] {
    const index = MarkdownSourceContextIndex.create(text);
    const lines = index.getLineStates();
    let line = 0;
    return getAllImageLinks(text)
        .sort((a, b) => a.index - b.index)
        .map(link => {
            while (line+1 < lines.length && lines[line+1].from <= link.index) line++;
            const path = lines[line]?.table && link.source.startsWith("![[")
                ? getAllImageLinks(decodeTableLink(link.source))[0]?.path ?? link.path : link.path;
            return { ...link, path, context: index.contextAt(link.index, link.index + link.source.length) };
        })
        .filter(link => isMarkdownSourceContextIncluded(link.context, options));
}

export function getImageSourceDescriptors(
    text: string,
    options: MarkdownSourceScanOptions = {},
    contextIndex = MarkdownSourceContextIndex.create(text)
): ImageSourceDescriptor[] {
    const descriptors: ImageSourceDescriptor[] = [];
    const occurrences = new Map<string, number>();
    const links = getAllImageLinks(text)
        .map(link => ({
            ...link,
            context: contextIndex.contextAt(link.index, link.index + link.source.length)
        }))
        .filter(link => isMarkdownSourceContextIncluded(link.context, options))
        .sort((left, right) => left.index - right.index);

    const lines = contextIndex.getLineStates();
    let line = 0;
    for (const link of links) {
        while (line + 1 < lines.length && lines[line + 1].from <= link.index) line++;
        const { table, admonitionLine } = lines[line];
        const column = table?.cells.findIndex(cell =>
            link.index >= lines[line].from + cell.from
            && link.index + link.source.length <= lines[line].from + cell.to) ?? -1;
        const tableCell = table && column >= 0
            ? { headerLine: table.headerLine, row: table.row, column } : undefined;
        // Decode only the table escape layer in the label. The original link,
        // destination, title and document offsets must remain byte-for-byte intact.
        const displayLink = tableCell ? decodeTableLink(link.source) : link.source;
        const pipeData = pipeSyntaxParser.parsePipeSyntax(displayLink, { attributeMode: 'display' });
        const path = tableCell && pipeData?.linkType === 'wiki' ? pipeData.path : link.path;
        const key = normalizeDescriptorPath(path);
        const ordinal = occurrences.get(key) ?? 0;
        occurrences.set(key, ordinal + 1);
        const lineStart = text.lastIndexOf('\n', Math.max(0, link.index - 1)) + 1;
        const newline = text.indexOf('\n', link.index + link.source.length);
        const lineEnd = newline < 0 ? text.length : newline;
        descriptors.push({
            ...link,
            path,
            ...(tableCell ? { tableCell } : {}),
            ...(admonitionLine !== undefined ? { admonitionLine } : {}),
            end: link.index + link.source.length,
            line,
            lineStart,
            lineEnd,
            ordinal,
            normalizedTarget: key,
            standalone: false,
            layoutScope: getDescriptorLayoutScope(
                text.slice(lineStart, link.index),
                link.context
            ),
            pipeData
        });
    }

    // Source order makes the two neighbours sufficient, even in a long note.
    for (const [i, descriptor] of descriptors.entries()) {
        const sharesLine = descriptors[i-1]?.line === descriptor.line || descriptors[i+1]?.line === descriptor.line;
        descriptor.standalone = isStandaloneDescriptor(text, descriptor, sharesLine, contextIndex);
    }

    return descriptors;
}

function getDescriptorLayoutScope(
    prefix: string,
    context: MarkdownSourceContext
): ImageSourceDescriptor['layoutScope'] {
    if (context === 'callout' || context === 'admonition') return 'semantic';
    if (/^\s*>/.test(prefix)) return 'semantic';
    if (/^\s*(?:[-+*]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/.test(prefix)) return 'semantic';
    return 'root';
}

export function getCaptionLinkDescriptors(
    text: string,
    options: MarkdownSourceScanOptions = {}
): ImageSourceDescriptor[] {
    return getImageSourceDescriptors(text, options);
}

export function getImageSourceKey(descriptor: ImageSourceDescriptor): string {
    return [
        descriptor.index,
        descriptor.end,
        descriptor.ordinal,
        descriptor.normalizedTarget
    ].join(':');
}

export type ImageLayoutKey = string;

/** Stable across edits before an image; used only for non-destructive DOM layout binding. */
export function getImageLayoutKey(descriptor: ImageSourceDescriptor): ImageLayoutKey {
    return `${descriptor.ordinal}:${descriptor.normalizedTarget}`;
}

export function getContextualReferenceLinks(
    text: string,
    options: MarkdownSourceScanOptions = {},
    index = MarkdownSourceContextIndex.create(text)
): ContextualReferenceLink[] {
    const lines = index.getLineStates();
    let line = 0;
    return getAllReferenceLinks(text)
        .map(link => {
            while (line + 1 < lines.length && lines[line + 1].from <= link.index) line++;
            const path = lines[line]?.table && link.syntax === "wiki"
                ? getAllReferenceLinks(decodeTableLink(link.source))[0]?.path ?? link.path
                : link.path;
            return { ...link, path, context: index.contextAt(link.index, link.index + link.source.length) };
        })
        .filter(link => isMarkdownSourceContextIncluded(link.context, options));
}

export function isMarkdownSourceContextIncluded(
    context: MarkdownSourceContext,
    options: MarkdownSourceScanOptions = {}
): boolean {
    const resolved = { ...DEFAULT_SCAN_OPTIONS, ...options };
    switch (context) {
        case 'fenced-code':
            return resolved.includeFencedCode;
        case 'frontmatter':
            return resolved.includeFrontmatter;
        case 'inline-code':
            return resolved.includeInlineCode;
        case 'html-comment':
            return resolved.includeHtmlComments;
        case 'prose':
        case 'callout':
        case 'admonition':
            return true;
    }
}

export function parseFenceOpening(line: string): FenceOpening | null {
    const candidate = stripBlockquotePrefixes(line);
    const match = candidate.match(/^\s*(`{3,}|~{3,})(.*)$/);
    if (!match) return null;

    const marker = match[1][0] as '`' | '~';
    const info = match[2].trim();
    if (marker === '`' && info.includes('`')) return null;

    return {
        marker,
        length: match[1].length,
        info,
        admonition: isAdmonitionFenceInfo(info)
    };
}

export function isFenceClosing(line: string, fence: FenceState): boolean {
    const candidate = stripBlockquotePrefixes(line);
    const marker = fence.marker === '`' ? '`' : '~';
    const match = candidate.match(/^\s*(`+|~+)\s*$/);
    return !!match
        && match[1][0] === marker
        && match[1].length >= fence.length;
}

export function isAdmonitionFenceInfo(info: string): boolean {
    const language = info.trim().split(/\s+/, 1)[0] ?? '';
    return /^ad-[a-z0-9][a-z0-9_-]*$/i.test(language);
}

export function containsAdmonitionBlock(text: string): boolean {
    const index = MarkdownSourceContextIndex.create(text);
    return getAllImageLinks(text).some(link =>
        index.contextAt(link.index, link.index + link.source.length) === 'admonition'
    ) || text.split(/\r?\n/).some(line => parseFenceOpening(line)?.admonition === true);
}

function scanLiteralRanges(
    line: string,
    lineOffset: number,
    initialState: LiteralScannerState,
    ranges: SourceRange[]
): LiteralScannerState {
    let htmlComment = initialState.htmlComment;
    let inlineBacktickLength = initialState.inlineBacktickLength;
    let index = 0;

    while (index < line.length) {
        if (htmlComment) {
            const close = line.indexOf('-->', index);
            const end = close >= 0 ? close + 3 : line.length;
            ranges.push({
                from: lineOffset + index,
                to: lineOffset + end,
                context: 'html-comment'
            });
            if (close < 0) return { htmlComment: true, inlineBacktickLength: null };
            htmlComment = false;
            index = end;
            continue;
        }

        if (inlineBacktickLength) {
            const close = findMatchingBacktickRun(line, index, inlineBacktickLength);
            const end = close >= 0 ? close + inlineBacktickLength : line.length;
            ranges.push({
                from: lineOffset + index,
                to: lineOffset + end,
                context: 'inline-code'
            });
            if (close < 0) {
                return { htmlComment: false, inlineBacktickLength };
            }
            inlineBacktickLength = null;
            index = end;
            continue;
        }

        if (line.startsWith('<!--', index)) {
            htmlComment = true;
            continue;
        }

        if (line[index] === '`' && isFenceLikeBacktickRun(line, index)) {
            index += countRun(line, index, '`');
            continue;
        }

        if (line[index] === '`') {
            const runLength = countRun(line, index, '`');
            const close = findMatchingBacktickRun(line, index + runLength, runLength);
            if (close >= 0) {
                ranges.push({
                    from: lineOffset + index,
                    to: lineOffset + close + runLength,
                    context: 'inline-code'
                });
                index = close + runLength;
                continue;
            }
            ranges.push({
                from: lineOffset + index,
                to: lineOffset + line.length,
                context: 'inline-code'
            });
            return { htmlComment: false, inlineBacktickLength: runLength };
        }

        index++;
    }

    return { htmlComment, inlineBacktickLength };
}

function findMatchingBacktickRun(line: string, from: number, length: number): number {
    let index = from;
    while (index < line.length) {
        if (line[index] !== '`') {
            index++;
            continue;
        }

        const runLength = countRun(line, index, '`');
        if (runLength === length) return index;
        index += runLength;
    }
    return -1;
}

function countRun(text: string, from: number, character: string): number {
    let end = from;
    while (end < text.length && text[end] === character) end++;
    return end - from;
}

function isFenceLikeBacktickRun(line: string, index: number): boolean {
    return countRun(line, index, '`') >= 3
        && /^\s*(?:>\s*)*$/.test(line.slice(0, index));
}

function stripBlockquotePrefixes(line: string): string {
    let remaining = line;
    while (true) {
        const match = remaining.match(/^\s{0,3}>[ \t]?/);
        if (!match) return remaining;
        remaining = remaining.slice(match[0].length);
    }
}

function isObsidianCalloutStart(line: string): boolean {
    return /^\s*(?:>\s*)+\[![^\]]+\][+-]?/.test(line);
}

function isBlockquoteLine(line: string): boolean {
    return /^\s*>/.test(line);
}

function findContainingRange(ranges: SourceRange[], offset: number): SourceRange | null {
    let low = 0;
    let high = ranges.length - 1;
    while (low <= high) {
        const middle = (low + high) >>> 1;
        const range = ranges[middle];
        if (offset < range.from) {
            high = middle - 1;
        } else if (offset >= range.to) {
            low = middle + 1;
        } else {
            return range;
        }
    }
    return null;
}

function findOverlappingRange(ranges: SourceRange[], from: number, to: number): SourceRange | null {
    for (const range of ranges) {
        if (range.to <= from) continue;
        if (range.from >= to) break;
        return range;
    }
    return null;
}

function normalizeDescriptorPath(path: string): string {
    return path.trim().replace(/\\/g, '/').toLowerCase();
}

function isStandaloneDescriptor(
    text: string,
    descriptor: ImageSourceDescriptor,
    sharesLine: boolean,
    contextIndex: MarkdownSourceContextIndex
): boolean {
    if (descriptor.tableCell) {
        const line = contextIndex.getLineStates()[descriptor.line];
        const cell = line.table?.cells[descriptor.tableCell.column];
        if (cell) return line.text.slice(cell.from, cell.to).trim() === descriptor.source;
    }
    if (sharesLine) return false;

    const lineText = text.slice(descriptor.lineStart, descriptor.lineEnd);
    const relativeFrom = descriptor.index - descriptor.lineStart;
    const relativeTo = descriptor.end - descriptor.lineStart;
    let visibleRemainder = '';

    for (let index = 0; index < lineText.length; index++) {
        const absolute = descriptor.lineStart + index;
        if (index >= relativeFrom && index < relativeTo) continue;
        const context = contextIndex.contextAt(absolute, absolute + 1);
        if (context === 'inline-code' || context === 'html-comment') continue;
        visibleRemainder += lineText[index];
    }

    return stripContainerPrefixes(visibleRemainder).trim().length === 0;
}

function stripContainerPrefixes(value: string): string {
    let remaining = value;
    let previous = '';
    while (remaining !== previous) {
        previous = remaining;
        remaining = remaining
            .replace(/^\s*>[ \t]?/, '')
            .replace(/^\s*(?:[-+*]|\d+[.)])[ \t]+/, '')
            .replace(/^\s*\[[ xX]\][ \t]+/, '');
    }
    return remaining;
}

function snapshotLexicalState(
    frontmatter: boolean,
    fence: FenceState | null,
    literalState: LiteralScannerState,
    callout: boolean
): MarkdownSourceLexicalState {
    return {
        frontmatter,
        fence: fence ? { ...fence } : null,
        htmlComment: literalState.htmlComment,
        inlineBacktickLength: literalState.inlineBacktickLength,
        callout
    };
}
