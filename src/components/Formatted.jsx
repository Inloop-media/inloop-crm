// Text people paste from ChatGPT or Google Docs (# headings, **bold**, - lists, 1. lists, | tables |) shown the way
// it was meant to look. It only builds React elements, so nothing in the text can run as HTML.
import Linkify from "@/components/Linkify";

const ITEM = /^(\s*)(?:([-*•–])|(\d+)[.)])\s+(.*)$/;
const HEAD = /^\s*(#{1,6})\s+(.*?)\s*#*\s*$/;
const RULE = /^\s*([-*_])(?:\s*\1){2,}\s*$/;
const ROW = /^\s*\|.*\|\s*$/;
const cells = (l) => l.trim().slice(1, -1).split("|").map((c) => c.trim());

function Inline({ text }) {
  return text.split(/(\*\*[^*]+\*\*)/).map((p, i) => (i % 2 ? <strong key={i} className="font-semibold text-ink"><Linkify text={p.slice(2, -2)} /></strong> : <Linkify key={i} text={p} />));
}

/** Lines → blocks: heading, rule, table, list, or a paragraph that keeps its line breaks. */
export function blocks(text) {
  const out = [];
  let para = null;
  const lines = String(text || "").replace(/\r\n?/g, "\n").split("\n");
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const last = out[out.length - 1];
    const head = l.match(HEAD);
    const item = l.match(ITEM);
    if (!l.trim()) {
      para = null;
      continue;
    }
    if (head) out.push({ type: "head", level: head[1].length, text: head[2].replaceAll("**", "") });
    else if (RULE.test(l)) out.push({ type: "rule" });
    else if (ROW.test(l)) {
      const rows = [];
      for (; i < lines.length && ROW.test(lines[i]); i++) if (!/^[\s|:-]+$/.test(lines[i])) rows.push(cells(lines[i]));
      i--;
      if (rows.length) out.push({ type: "table", rows });
    } else if (item) {
      const one = { depth: Math.min(3, Math.floor(item[1].replaceAll("\t", "  ").length / 2)), n: item[3], text: item[4] };
      if (last?.type === "list") last.items.push(one);
      else out.push({ type: "list", items: [one] });
    } else if (para) {
      para.text += `\n${l}`;
      continue;
    } else {
      para = { type: "para", text: l };
      out.push(para);
      continue;
    }
    para = null;
  }
  return out;
}

export default function Formatted({ text }) {
  return (
    <div className="flex flex-col gap-3 break-words text-[15px] leading-relaxed text-ink/85">
      {blocks(text).map((b, i) => {
        if (b.type === "head") {
          const size = b.level === 1 ? "text-xl" : b.level === 2 ? "text-[17px]" : "text-[15px]";
          return <h3 key={i} className={`font-semibold leading-snug text-ink ${size} ${i ? "mt-3" : ""}`}><Inline text={b.text} /></h3>;
        }
        if (b.type === "rule") return <hr key={i} className="my-1 border-line" />;
        if (b.type === "list")
          return (
            <ul key={i} className="flex flex-col gap-1.5">
              {b.items.map((t, k) => (
                <li key={k} className="flex gap-2.5" style={{ paddingLeft: t.depth * 20 }}>
                  <span aria-hidden={!t.n} className="min-w-4 shrink-0 text-muted">{t.n ? `${t.n}.` : "•"}</span>
                  <span className="min-w-0"><Inline text={t.text} /></span>
                </li>
              ))}
            </ul>
          );
        if (b.type === "table")
          return (
            <div key={i} className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <tbody>
                  {b.rows.map((r, k) => (
                    <tr key={k} className={`border-b border-line align-top ${k ? "" : "font-semibold text-ink"}`}>
                      {r.map((c, j) => <td key={j} className="py-2 pr-4"><Inline text={c} /></td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        return <p key={i} className="whitespace-pre-wrap"><Inline text={b.text} /></p>;
      })}
    </div>
  );
}
