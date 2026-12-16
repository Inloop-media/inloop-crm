import Icon from "@/components/Icon";

// A file's tile: its type, not a preview. Previews pulled every picture and video (Drive ones through the CRM
// server, stored ones from Supabase) on every page load and live refresh, and that download traffic is what
// the Supabase / Vercel plans limit. The file opens in Drive or a new tab when clicked.
const ext = (n) => (String(n || "").match(/\.([a-z0-9]{1,5})$/i)?.[1] || "").toUpperCase();
const isVid = (n) => /\.(mp4|mov|webm|m4v|avi|mkv)$/i.test(n || "");
const isPic = (n) => /\.(jpe?g|png|webp|gif|heic|avif|psd|ai|svg)$/i.test(n || "");

const TONE = { vid: "bg-violet-500", pic: "bg-sky-500", pdf: "bg-rose-500", other: "bg-brand" };

export default function FileThumb({ f, className = "", iconSize = 22 }) {
  const link = !f.storage_path && !f.drive;
  const kind = isVid(f.name) ? "vid" : isPic(f.name) ? "pic" : /\.pdf$/i.test(f.name || "") ? "pdf" : "other";
  return (
    <span className={`grid place-items-center bg-panel-2 text-muted ${className}`}>
      {link ? (
        <Icon name="link" size={iconSize} />
      ) : (
        <span className="flex flex-col items-center gap-1.5">
          <span className={`grid h-12 w-11 place-items-center rounded-lg text-[11px] font-bold text-white ${TONE[kind]}`}>{kind === "vid" ? "▶" : ext(f.name) || <Icon name="file" size={iconSize} />}</span>
          <span className="text-[10.5px]">{f.drive ? "Open in Drive" : kind === "vid" ? "Video" : kind === "pic" ? "Picture" : ext(f.name) || "File"}</span>
        </span>
      )}
    </span>
  );
}
