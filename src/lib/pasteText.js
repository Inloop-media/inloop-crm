// Text boxes only take plain text, and the browser's plain text drops list markers (Google Docs, ChatGPT, web pages).
// This rebuilds the text from the copied HTML with "• " and "1. " in place.

const BLOCK = /^(P|DIV|H[1-6]|SECTION|ARTICLE|HEADER|FOOTER|MAIN|BLOCKQUOTE|PRE|TABLE|TR|UL|OL|HR)$/;
const SKIP = /^(STYLE|SCRIPT|TITLE|META|LINK|TEMPLATE)$/;
const squash = (s) => s.replace(/[ \t\r\n\f]+/g, " ");

/** Copied HTML → text with its bullets and numbers, or null when the browser's own plain text is fine. */
export function listText(html, plain = "") {
  if (!/<li[\s>]/i.test(html || "")) return null;
  if (/^\s*[•◦▪‣·●○■]\s*\S/m.test(plain)) return null; // the source already wrote its bullets
  const body = new DOMParser().parseFromString(html, "text/html").body;
  // One item is usually a line picked out of a list, wanted as just that line
  if (body.querySelectorAll("li").length < 2) return null;

  const lines = []; // { text, item } — item lines sit close together, the rest get a blank line between
  let cur = null;
  const flush = () => {
    const text = cur?.text.replace(/ *\n */g, "\n").trim();
    if (text) lines.push({ text: cur.mark + text.replaceAll("\n", `\n${" ".repeat(cur.mark.length)}`), item: cur.item });
    cur = null;
  };
  const add = (text, li) => {
    if (!cur) {
      if (!text.trim()) return;
      cur = { text: "", item: Boolean(li), mark: li ? (li.used ? " ".repeat(li.mark.length) : li.mark) : "" };
      if (li) li.used = true;
    }
    cur.text += text;
  };

  const walk = (node, li, depth) => {
    for (const n of node.childNodes) {
      if (n.nodeType === 3) add(squash(n.data), li);
      else if (n.nodeType !== 1 || SKIP.test(n.tagName)) continue;
      else if (n.tagName === "BR") add("\n", li);
      else if (n.tagName === "UL" || n.tagName === "OL") {
        flush();
        list(n, depth);
        flush();
      } else if (BLOCK.test(n.tagName)) {
        flush();
        walk(n, li, depth);
        flush();
      } else {
        walk(n, li, depth);
        if (n.tagName === "TD" || n.tagName === "TH") add(" ", li);
      }
    }
  };
  const list = (el, depth) => {
    let no = Number(el.getAttribute("start")) || 1;
    for (const c of el.children) {
      if (c.tagName === "LI") {
        if (c.getAttribute("value")) no = Number(c.getAttribute("value")) || no;
        const mark = "  ".repeat(depth) + (el.tagName === "OL" ? `${no++}. ` : "• ");
        flush();
        walk(c, { mark, used: false }, depth + 1);
        flush();
      } else if (c.tagName === "UL" || c.tagName === "OL") list(c, depth + 1); // Google Docs nests lists this way
      else walk(c, null, depth);
    }
  };
  walk(body, null, 0);
  flush();
  return lines.reduce((out, l, i) => out + (i ? (l.item && lines[i - 1].item ? "\n" : "\n\n") : "") + l.text, "").replaceAll("\u00a0", " ") || null;
}
