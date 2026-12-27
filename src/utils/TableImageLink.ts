/** A Markdown table escapes the label one more time than normal link syntax.
 * In particular a literal pipe in a caption must survive both parsers. */
function changeLabel(link: string, encode: boolean): string {
    const end = link.startsWith("![[") || link.startsWith("[[") ? link.length : link.indexOf("](");
    if (end < 0) return link;
    return link.slice(0, end).replace(/(\\*)\|/g, (pipe: string, prefix: string) => {
        if (encode) return "\\".repeat(prefix.length * 2 + 1) + "|";
        return prefix.length ? "\\".repeat(Math.floor(prefix.length / 2)) + "|" : pipe;
    }) + link.slice(end);
}

export function encodeTableLink(link: string): string { return changeLabel(link, true); }
export function decodeTableLink(link: string): string { return changeLabel(link, false); }
