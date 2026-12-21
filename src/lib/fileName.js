/**
 * A file's name made safe for storage. The ending always stays (a very long name used to lose its ".pdf"), and
 * dots never double up: saved files with ".." in their path are refused, so "quote..pdf" could not be sent.
 */
export function safeFileName(name) {
  const s = String(name || "").trim().replace(/[^\w.\-]+/g, "_").replace(/\.{2,}/g, ".");
  const end = s.match(/\.[A-Za-z0-9]{1,8}$/)?.[0] || "";
  return s.slice(0, s.length - end.length).slice(0, 110) + end || "file";
}
