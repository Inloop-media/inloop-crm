/**
 * Links for a task's file: `href` opens it, `thumb` is its picture, `download` saves it.
 * A file on Google Drive opens in Drive, but its picture and download come through the CRM (/api/files),
 * so they work whichever Google account the browser is signed into. A plain link has no download.
 */
export function fileLinks(f, signed = {}) {
  if (f.drive_file_id) return { ...f, drive: true, href: f.url, thumb: `/api/files/${f.id}?thumb=1`, download: `/api/files/${f.id}` };
  if (!f.storage_path) return { ...f, href: f.url, thumb: "", download: "" };
  const href = signed[f.storage_path] || "";
  return { ...f, href, thumb: href, download: href ? `${href}${href.includes("?") ? "&" : "?"}download=${encodeURIComponent(f.name || "file")}` : "" };
}
