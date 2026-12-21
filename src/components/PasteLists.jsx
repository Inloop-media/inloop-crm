"use client";

import { useEffect } from "react";
import { listText } from "@/lib/pasteText";

/** Keeps bullets and numbers when a list is pasted into any text box. Opt out with data-plain-paste. */
export default function PasteLists() {
  useEffect(() => {
    const onPaste = (e) => {
      const box = e.target;
      if (e.defaultPrevented || box?.tagName !== "TEXTAREA" || box.readOnly || box.disabled || "plainPaste" in box.dataset) return;
      const text = listText(e.clipboardData?.getData("text/html"), e.clipboardData?.getData("text/plain"));
      if (!text) return;
      e.preventDefault();
      // insertText keeps undo and maxLength working, and tells React about the change
      if (document.execCommand("insertText", false, text)) return;
      const room = box.maxLength < 0 ? text.length : Math.max(0, box.maxLength - box.value.length + box.selectionEnd - box.selectionStart);
      box.setRangeText(text.slice(0, room), box.selectionStart, box.selectionEnd, "end");
      box.dispatchEvent(new Event("input", { bubbles: true }));
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, []);
  return null;
}
