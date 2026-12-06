"use client";
// Opens the browser's print dialog ("Save as PDF") once the page is ready, and as a button.
import { useEffect } from "react";

export default function PrintButton({ auto = false }) {
  useEffect(() => {
    if (!auto) return;
    const t = setTimeout(() => window.print(), 400);
    return () => clearTimeout(t);
  }, [auto]);
  return (
    <button type="button" onClick={() => window.print()} className="no-print rounded-lg bg-black px-4 py-2 text-sm font-medium text-white">
      Print / Save as PDF
    </button>
  );
}
