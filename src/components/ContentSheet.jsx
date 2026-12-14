"use client";
// The Content Sheet grid: a spreadsheet over the content calendar. Click a cell (or start typing) to edit,
// Enter / Tab to save and move on, paste rows straight from Google Sheets / Excel. Brand tabs and
// "All brands" save into the calendar as you go; free tabs (added with +) keep drafts until moved to a brand.
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Icon from "@/components/Icon";
import { SHEET_COLUMNS, SHEET_KINDS, parseTSV } from "@/lib/sheetColumns";
import { rowsToItems } from "@/lib/sheetImport";
import { taskKindLabel } from "@/lib/constants";
import { saveCalendarSheet, saveTabRows, createSheetTab, renameSheetTab, moveSheetTab, deleteSheetTab, moveRowsToBrand } from "@/app/(crm)/sheet/actions";

const dayFmt = new Intl.DateTimeFormat("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const showDay = (d) => (/^\d{4}-\d{2}-\d{2}$/.test(d || "") ? dayFmt.format(new Date(`${d}T00:00:00Z`)) : d || "");

/** Every column of this tab: Brand (on All brands), the post fields, then the sheet-only columns found in the rows. */
function useColumns(tab, rows) {
  return useMemo(() => {
    const extras = [];
    for (const r of rows) for (const x of r.extra || []) if (x.label && !extras.includes(x.label)) extras.push(x.label);
    return [
      ...(tab.kind === "all" ? [{ key: "brand", label: "Brand", width: 140 }] : []),
      ...SHEET_COLUMNS,
      ...extras.map((l) => ({ key: `extra:${l}`, label: l, width: 200 })),
    ];
  }, [tab.kind, rows]);
}

const cellValue = (row, key, brandName) => {
  if (key === "brand") return brandName(row.brand_id);
  if (key.startsWith("extra:")) return (row.extra || []).find((x) => x.label === key.slice(6))?.value || "";
  return row[key] ?? "";
};

export default function ContentSheet({ month, monthName, tab, tabKey, brands, freeTabs, tabsReady, rows: serverRows, canEdit, canDelete }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const [savedAt, setSavedAt] = useState(0);

  // Local copy of the rows: edits show at once, the server catches up (and live pings reload it).
  const [rows, setRows] = useState(serverRows);
  const [seen, setSeen] = useState(serverRows);
  if (seen !== serverRows) {
    setSeen(serverRows);
    setRows((cur) => [...serverRows, ...cur.filter((r) => r.draft)]); // keep unsaved drafts
  }

  const brandName = useCallback((id) => brands.find((b) => b.id === id)?.name || "", [brands]);
  const columns = useColumns(tab, rows);
  const [sel, setSel] = useState({ r: 0, c: tab.kind === "all" ? 4 : 3 });
  const [editing, setEditing] = useState(null); // { r, c, value }
  const [checked, setChecked] = useState(() => new Set());
  const box = useRef(null);

  const isFree = tab.kind === "free";
  const save = useCallback(
    (ops) =>
      new Promise((resolve) =>
        start(async () => {
          const res = isFree ? await saveTabRows(tab.id, month, ops) : await saveCalendarSheet(month, ops);
          setError(res.error || "");
          // Saved: the action already sent the new sheet back
          if (res.ok) setSavedAt(Date.now());
          else router.refresh();
          resolve(res);
        })
      ),
    [isFree, tab.id, month, router]
  );

  const defaultBrand = tab.kind === "brand" ? tab.id : "";
  const newDraft = (from = {}) => ({
    id: `draft-${Math.random().toString(36).slice(2)}`,
    draft: true,
    brand_id: from.brand_id || defaultBrand,
    publish_on: from.publish_on || `${month}-01`,
    kind: "post",
    platform: "instagram",
    title: "",
    notes: "",
    creative_brief: "",
    creative_direction: "",
    caption_direction: "",
    caption: "",
    cta_objective: "",
    extra: [],
    locked: false,
  });

  // apply one value to a row (locally) and return the updated row
  const applyLocal = (row, key, value) => {
    if (key === "brand") return { ...row, brand_id: brands.find((b) => b.name.toLowerCase() === String(value).trim().toLowerCase())?.id || row.brand_id };
    if (key.startsWith("extra:")) {
      const label = key.slice(6);
      const list = (row.extra || []).filter((x) => x.label !== label);
      return { ...row, extra: [...list, { label, value }] };
    }
    return { ...row, [key]: value };
  };

  /** Edits from a cell or a paste: { rowIndex, key, value }[] (rowIndex past the end = new rows). */
  const commit = useCallback(
    async (cells) => {
      if (!canEdit || !cells.length) return;
      let next = [...rows];
      const updates = [];
      const touchedDrafts = new Set();
      for (const { r, key, value } of cells) {
        while (r >= next.length) next.push(newDraft(next[next.length - 1]));
        const row = next[r];
        if (String(cellValue(row, key, brandName)) === String(value)) continue;
        next[r] = applyLocal(row, key, value);
        if (row.draft) touchedDrafts.add(next[r].id);
        else if (key !== "brand") updates.push({ id: row.id, field: key, value });
      }
      // drafts become real rows once they have a content idea (and, on All brands, a brand)
      const ready = next.filter((x) => touchedDrafts.has(x.id) && x.title.trim() && (isFree || x.brand_id));
      const waiting = next.filter((x) => touchedDrafts.has(x.id) && !ready.includes(x));
      if (waiting.some((x) => x.title.trim() && !x.brand_id)) setError("Pick a brand for the new row (type the brand name in the Brand column).");
      setRows(next);
      if (!updates.length && !ready.length) return;
      const adds = ready.map(({ id, draft, locked, ...fields }) => (void id, void draft, void locked, fields));
      await save({ updates, adds });
      if (ready.length) setRows((cur) => cur.filter((x) => !ready.some((d) => d.id === x.id)));
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- newDraft/applyLocal are plain helpers of this render
    [rows, canEdit, brandName, isFree, save]
  );

  /* ---------- keyboard + editing ---------- */
  const startEdit = (r, c, initial) => {
    if (!canEdit) return;
    const col = columns[c];
    const row = rows[r];
    if (!col || !row) return;
    if (col.key === "brand" && !row.draft) return; // a post's brand doesn't change here
    setEditing({ r, c, value: initial ?? String(cellValue(row, col.key, brandName)) });
  };
  const finishEdit = (move) => {
    if (!editing) return;
    const { r, c, value } = editing;
    setEditing(null);
    commit([{ r, key: columns[c].key, value }]);
    if (move) moveSel(move[0], move[1]);
    box.current?.focus();
  };
  const moveSel = (dr, dc) =>
    setSel((s) => ({ r: Math.max(0, Math.min(rows.length, s.r + dr)), c: Math.max(0, Math.min(columns.length - 1, s.c + dc)) }));

  const onKeyDown = (e) => {
    if (editing) return;
    const k = e.key;
    if (k === "ArrowDown") return e.preventDefault(), moveSel(1, 0);
    if (k === "ArrowUp") return e.preventDefault(), moveSel(-1, 0);
    if (k === "ArrowLeft") return e.preventDefault(), moveSel(0, -1);
    if (k === "ArrowRight" || k === "Tab") return e.preventDefault(), moveSel(0, e.shiftKey && k === "Tab" ? -1 : 1);
    if (k === "Enter" || k === "F2") {
      e.preventDefault();
      if (sel.r >= rows.length) setRows((cur) => [...cur, newDraft(cur[cur.length - 1])]);
      return startEdit(sel.r, sel.c);
    }
    if ((k === "Backspace" || k === "Delete") && rows[sel.r]) {
      const key = columns[sel.c].key;
      if (key !== "title" && key !== "publish_on" && key !== "brand") commit([{ r: sel.r, key, value: "" }]);
      return;
    }
    if (k.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      if (sel.r >= rows.length) setRows((cur) => [...cur, newDraft(cur[cur.length - 1])]);
      startEdit(sel.r, sel.c, k);
    }
  };

  /* ---------- paste (from Google Sheets / Excel) ---------- */
  const onPaste = (e) => {
    if (editing || !canEdit) return;
    const text = e.clipboardData.getData("text/plain");
    if (!text) return;
    e.preventDefault();
    const grid = parseTSV(text).filter((r) => r.some((c) => String(c).trim() !== ""));
    if (!grid.length) return;

    // A block with its header row (Date, Content Idea…) → new rows, columns matched by name
    const parsed = grid.length > 1 ? rowsToItems(grid, month) : { error: "single" };
    if (!parsed.error && parsed.items.length && parsed.columns.some((c) => c.key === "publish_on")) {
      const cells = [];
      parsed.items.forEach((item, i) => {
        const r = rows.length + i;
        const brandCell = item.extra?.find((x) => /^brand/i.test(x.label));
        if (tab.kind === "all" && brandCell) cells.push({ r, key: "brand", value: brandCell.value });
        for (const col of columns) {
          if (col.key === "brand") continue;
          const v = col.key.startsWith("extra:") ? item.extra?.find((x) => x.label === col.key.slice(6))?.value : item[col.key];
          if (v) cells.push({ r, key: col.key, value: v });
        }
        for (const x of item.extra || []) if (!/^brand/i.test(x.label) && !columns.some((c) => c.key === `extra:${x.label}`) && x.value) cells.push({ r, key: `extra:${x.label}`, value: x.value });
      });
      return commit(cells);
    }
    // Plain cells → pasted from the selected cell, right and down (new rows below the last one)
    const cells = [];
    grid.forEach((line, i) =>
      line.forEach((v, j) => {
        const col = columns[sel.c + j];
        const r = sel.r + i;
        if (!col || (col.key === "brand" && rows[r] && !rows[r].draft)) return;
        cells.push({ r, key: col.key, value: String(v).trim() });
      })
    );
    commit(cells);
  };

  /* ---------- row actions ---------- */
  const toggle = (id) =>
    setChecked((s) => {
      const n = new Set(s);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });
  const picked = rows.filter((r) => checked.has(r.id));
  const removeRows = async () => {
    const drafts = picked.filter((r) => r.draft).map((r) => r.id);
    const real = picked.filter((r) => !r.draft && !r.locked);
    const kept = picked.filter((r) => r.locked).length;
    if (real.length && !window.confirm(`Delete ${real.length} row${real.length > 1 ? "s" : ""}${isFree ? "" : " from the calendar"}?${kept ? `\n${kept} already made into tasks or posted will stay.` : ""}`)) return;
    setRows((cur) => cur.filter((r) => !drafts.includes(r.id)));
    setChecked(new Set());
    if (real.length) await save({ deletes: real.map((r) => r.id) });
  };
  const [moveTo, setMoveTo] = useState("");
  const moveRows = () =>
    start(async () => {
      const ids = picked.filter((r) => !r.draft).map((r) => r.id);
      const res = await moveRowsToBrand(tab.id, ids, moveTo);
      setError(res.ok ? (res.left ? `${res.left} row${res.left > 1 ? "s" : ""} need a date and a content idea first.` : "") : res.error);
      if (res.ok) setChecked(new Set()), setSavedAt(Date.now());
      router.refresh();
    });

  // keep the selected cell in view
  useEffect(() => {
    box.current?.querySelector(`[data-cell="${sel.r}-${sel.c}"]`)?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [sel]);

  const lockedCount = rows.filter((r) => r.locked).length;

  return (
    <div className="rise mt-5 flex flex-col [animation-delay:60ms]">
      {/* toolbar */}
      <div className="mb-2 flex min-h-9 flex-wrap items-center gap-2 text-xs">
        {canEdit && (
          <button
            onClick={() => {
              setRows((cur) => [...cur, newDraft(cur[cur.length - 1])]);
              setSel({ r: rows.length, c: tab.kind === "all" ? 0 : 3 });
              box.current?.focus();
            }}
            className="btn-ghost btn-sm"
          >
            <Icon name="plus" size={13} /> Add row
          </button>
        )}
        {picked.length > 0 && canEdit && (
          <>
            {(isFree || canDelete) && (
              <button onClick={removeRows} disabled={pending} className="btn-ghost btn-sm text-rose-400">
                <Icon name="trash" size={13} /> Delete {picked.length}
              </button>
            )}
            {isFree && (
              <span className="flex items-center gap-1.5">
                <select value={moveTo} onChange={(e) => setMoveTo(e.target.value)} className="field w-auto py-1.5 text-xs">
                  <option value="">Move to brand…</option>
                  {brands.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
                <button onClick={moveRows} disabled={!moveTo || pending} className="btn-primary btn-sm">
                  Move {picked.length}
                </button>
              </span>
            )}
          </>
        )}
        <span className="ml-auto flex items-center gap-3 text-muted">
          {error && <span className="text-rose-400">{error}</span>}
          {pending ? "Saving…" : savedAt ? "✓ Saved" : ""}
          <span className="hidden md:inline">
            {rows.filter((r) => !r.draft).length} rows · {monthName}
            {lockedCount ? ` · ${lockedCount} locked (task / posted)` : ""}
          </span>
        </span>
      </div>

      {!canEdit && <p className="mb-2 text-xs text-muted">You can view the sheet. Strategists and heads edit it.</p>}

      {/* the grid */}
      <div
        ref={box}
        tabIndex={0}
        onKeyDown={onKeyDown}
        onPaste={onPaste}
        className="relative h-[calc(100svh-260px)] min-h-[360px] overflow-auto rounded-t-xl border border-line bg-panel outline-none"
      >
        <table className="border-separate border-spacing-0 text-[12.5px]">
          <thead className="sticky top-0 z-20">
            <tr>
              <th className="sticky left-0 z-30 w-12 border-b border-r border-line bg-panel-2 px-2 py-2 text-[11px] font-medium text-muted">#</th>
              {columns.map((c, ci) => (
                <th
                  key={c.key}
                  style={{ minWidth: c.width, maxWidth: c.width }}
                  className={`border-b border-r border-line bg-panel-2 px-2.5 py-2 text-left text-[11px] font-medium uppercase tracking-wide ${ci === sel.c ? "text-ink" : "text-muted"}`}
                >
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {[...rows, null].map((row, r) => (
              <tr key={row?.id || "end"} className={row?.locked ? "bg-panel-2/40" : ""}>
                <td className="sticky left-0 z-10 border-b border-r border-line bg-panel px-2 py-1.5 text-center text-[11px] text-muted">
                  {row ? (
                    <label className="flex cursor-pointer items-center justify-center gap-1">
                      <input type="checkbox" checked={checked.has(row.id)} onChange={() => toggle(row.id)} className="h-3.5 w-3.5 accent-[var(--color-brand)]" />
                      {row.locked ? <Icon name="lock" size={11} className="text-faint" /> : <span className="w-[11px] text-[10px]">{r + 1}</span>}
                    </label>
                  ) : (
                    ""
                  )}
                </td>
                {columns.map((col, c) => {
                  const on = sel.r === r && sel.c === c;
                  const isEditing = editing && editing.r === r && editing.c === c;
                  const v = row ? cellValue(row, col.key, brandName) : "";
                  const shown = col.key === "publish_on" ? showDay(v) : col.key === "kind" ? (v ? taskKindLabel(v) : "") : v;
                  return (
                    <td
                      key={col.key}
                      data-cell={`${r}-${c}`}
                      onMouseDown={() => setSel({ r, c })}
                      onDoubleClick={() => {
                        if (!row) setRows((cur) => [...cur, newDraft(cur[cur.length - 1])]);
                        startEdit(r, c);
                      }}
                      style={{ minWidth: col.width, maxWidth: col.width }}
                      className={`relative h-9 cursor-cell border-b border-r border-line px-2.5 py-1.5 align-top ${on ? "outline outline-2 -outline-offset-2 outline-[var(--color-brand)]" : ""} ${row?.draft ? "bg-amber-400/5" : ""} ${col.key === "title" ? "font-medium" : "text-ink/85"}`}
                    >
                      {isEditing ? (
                        <Editor col={col} value={editing.value} brands={brands} onChange={(value) => setEditing((e) => ({ ...e, value }))} onDone={finishEdit} onCancel={() => (setEditing(null), box.current?.focus())} />
                      ) : (
                        <span className="line-clamp-2 whitespace-pre-wrap break-words">{shown}</span>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && (
          <p className="px-4 py-6 text-sm text-muted">
            Nothing for {monthName} yet. {canEdit ? "Paste rows from Google Sheets or Excel (with the header row), or click Add row." : ""}
          </p>
        )}
      </div>

      <TabBar tab={tab} tabKey={tabKey} brands={brands} freeTabs={freeTabs} tabsReady={tabsReady} month={month} canEdit={canEdit} />
      <p className="mt-2 pb-4 text-[11px] text-faint">
        Tips: type to edit · Enter saves and goes down · Tab goes right · Esc cancels · paste a block from Google Sheets (with its header row) to add posts · rows with a lock are tasks already — they can be edited, not deleted.
      </p>
    </div>
  );
}

/** The editor that opens inside a cell. */
function Editor({ col, value, brands, onChange, onDone: done, onCancel: cancel }) {
  const ref = useRef(null);
  // Enter / Tab / Esc close the editor, and the blur that follows must not save a second time
  const closed = useRef(false);
  const onDone = (move) => !closed.current && ((closed.current = true), done(move));
  const onCancel = () => !closed.current && ((closed.current = true), cancel());
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.focus();
    if (el.setSelectionRange && typeof el.value === "string") el.setSelectionRange(el.value.length, el.value.length);
  }, []);
  const keys = (e) => {
    if (e.key === "Escape") return e.preventDefault(), onCancel();
    if (e.key === "Tab") return e.preventDefault(), onDone([0, e.shiftKey ? -1 : 1]);
    if (e.key === "Enter" && !e.shiftKey && !e.altKey) return e.preventDefault(), onDone([1, 0]);
  };
  const base = "absolute left-0 top-0 z-20 w-full rounded-md border-2 border-[var(--color-brand)] bg-panel px-2.5 py-1.5 text-[12.5px] text-ink shadow-xl outline-none";
  if (col.key === "kind")
    return (
      <select ref={ref} value={value} onChange={(e) => onChange(e.target.value)} onKeyDown={keys} onBlur={() => onDone()} className={base}>
        {SHEET_KINDS.map((k) => (
          <option key={k} value={k}>
            {taskKindLabel(k)}
          </option>
        ))}
      </select>
    );
  if (col.key === "brand")
    return (
      <select ref={ref} value={brands.find((b) => b.name === value)?.name || ""} onChange={(e) => onChange(e.target.value)} onKeyDown={keys} onBlur={() => onDone()} className={base}>
        <option value="">Pick a brand…</option>
        {brands.map((b) => (
          <option key={b.id}>{b.name}</option>
        ))}
      </select>
    );
  if (col.key === "publish_on")
    return <input ref={ref} type="date" value={/^\d{4}-\d{2}-\d{2}$/.test(value) ? value : ""} onChange={(e) => onChange(e.target.value)} onKeyDown={keys} onBlur={() => onDone()} className={base} />;
  return (
    <textarea
      ref={ref}
      value={value}
      rows={Math.min(10, Math.max(2, String(value).split("\n").length + 1))}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={keys}
      onBlur={() => onDone()}
      className={`${base} min-h-[72px] resize-y`}
      style={{ minWidth: Math.max(col.width, 260) }}
    />
  );
}

/** Sheet tabs along the bottom: All brands · every brand · free tabs · + */
function TabBar({ tab, tabKey, brands, freeTabs, tabsReady, month, canEdit }) {
  const router = useRouter();
  const [menu, setMenu] = useState(null); // free tab id
  const [, start] = useTransition();
  const go = (key) => router.push(`/sheet?${new URLSearchParams({ tab: key, month })}`);
  const run = (fn) =>
    start(async () => {
      const res = await fn();
      if (res && !res.ok) window.alert(res.error);
      setMenu(null);
      router.refresh();
    });
  // a render helper (not a component), so tabs keep their state across renders
  const tabEl = ({ k, label, free }) => (
    <div key={k} className="relative shrink-0">
      <button
        onClick={() => go(k)}
        onContextMenu={(e) => free && canEdit && (e.preventDefault(), setMenu(free.id))}
        onDoubleClick={() => free && canEdit && run(() => { const n = window.prompt("Rename tab", free.name); return n ? renameSheetTab(free.id, n) : null; })}
        className={`flex items-center gap-1.5 whitespace-nowrap rounded-b-lg border border-t-0 px-3 py-2 text-xs transition ${k === tabKey ? "border-line bg-panel font-medium text-ink shadow-sm" : "border-transparent text-muted hover:text-ink"}`}
      >
        {free && <Icon name="file" size={11} />}
        {label}
        {free && canEdit && (
          <span
            role="button"
            tabIndex={-1}
            onClick={(e) => (e.stopPropagation(), setMenu(menu === free.id ? null : free.id))}
            className="ml-0.5 grid h-4 w-4 place-items-center rounded hover:bg-panel-2"
            aria-label="Tab options"
          >
            <Icon name="chevron" size={10} className="rotate-180" />
          </span>
        )}
      </button>
      {free && menu === free.id && (
        <div className="pop absolute bottom-full left-0 z-40 mb-1 flex w-40 flex-col p-1 text-xs">
          <button className="rounded-lg px-3 py-2 text-left hover:bg-panel-2" onClick={() => run(() => { const n = window.prompt("Rename tab", free.name); return n ? renameSheetTab(free.id, n) : null; })}>
            Rename
          </button>
          <button className="rounded-lg px-3 py-2 text-left hover:bg-panel-2" onClick={() => run(() => moveSheetTab(free.id, -1))}>
            ← Move left
          </button>
          <button className="rounded-lg px-3 py-2 text-left hover:bg-panel-2" onClick={() => run(() => moveSheetTab(free.id, 1))}>
            Move right →
          </button>
          <button
            className="rounded-lg px-3 py-2 text-left text-rose-400 hover:bg-panel-2"
            onClick={() => window.confirm(`Delete the tab "${free.name}" and its rows? Rows already moved to a brand stay on the calendar.`) && run(async () => {
              const res = await deleteSheetTab(free.id);
              if (res.ok && tab.kind === "free" && tab.id === free.id) go("all");
              return res;
            })}
          >
            Delete tab
          </button>
        </div>
      )}
    </div>
  );
  return (
    <nav className="sticky bottom-0 z-30 -mt-px flex items-start gap-0.5 overflow-x-auto border-t border-line bg-bg/95 px-1 pb-1 backdrop-blur">
      {tabEl({ k: "all", label: "All brands" })}
      {brands.map((b) => tabEl({ k: b.id, label: b.name }))}
      {freeTabs.length > 0 && <span className="mx-1 mt-2 h-5 w-px shrink-0 bg-line" />}
      {freeTabs.map((t) => tabEl({ k: `t:${t.id}`, label: t.name, free: t }))}
      {canEdit && (
        <button
          onClick={() =>
            tabsReady
              ? run(async () => {
                  const n = window.prompt("Name the new tab (e.g. Ideas, Draft – January)");
                  if (!n) return null;
                  const res = await createSheetTab(n);
                  if (res.ok) go(`t:${res.id}`);
                  return res;
                })
              : window.alert("Free tabs need migration 046 — run it in Supabase first.")
          }
          className="ml-1 mt-1 grid h-7 w-7 shrink-0 place-items-center rounded-lg text-muted hover:bg-panel-2 hover:text-ink"
          aria-label="Add a tab"
          title="Add a tab"
        >
          <Icon name="plus" size={14} />
        </button>
      )}
    </nav>
  );
}
