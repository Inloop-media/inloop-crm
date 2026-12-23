"use client";
// "Files (optional)" when giving a task (New task, and assigning a post from the calendar): drag or pick
// files for the person doing it, plus the upload that runs once the task exists.
import { MAX_FILE_MB } from "@/lib/fileLimit";
import Icon from "@/components/Icon";
import FileDrop from "@/components/FileDrop";
import { addTaskFile, startTaskUpload } from "@/app/(crm)/tasks/actions";
import { putFile } from "@/lib/putFile";

/** Upload the picked files to a task as references. `onProgress` gets a line to show. Returns { ok, error }. */
export async function uploadTaskFiles(taskId, files, onProgress) {
  try {
    for (const [i, file] of files.entries()) {
      onProgress?.(`Uploading ${i + 1} of ${files.length}…`);
      const u = await startTaskUpload(taskId, file.name, file.size).catch(() => ({ ok: false, error: "The connection dropped. Try again." }));
      const up = u.ok
        ? await putFile(u, file, undefined, (p) => onProgress?.(`Uploading ${i + 1} of ${files.length}… ${p}%`))
        : { error: { message: u.error } };
      if (up.error) return { ok: false, error: `Task given, but "${file.name}" didn't upload: ${up.error.message} — add it from the task page.` };
      const saved = await addTaskFile(taskId, { path: u.path, name: file.name, size: file.size, role: "reference" }).catch(() => ({ ok: false, error: "The connection dropped. Try again." }));
      if (saved && !saved.ok) return { ok: false, error: `Task given, but "${file.name}" didn't save: ${saved.error} — add it from the task page.` };
    }
    return { ok: true };
  } finally {
    onProgress?.("");
  }
}

export default function TaskFilesField({ files, setFiles, title = "Files (optional)", what = "references, copy, raw footage", drop = "Drop to attach to this task", canDrop = true }) {
  return (
    <div>
      <FileDrop enabled={canDrop} onFiles={(picked) => setFiles((cur) => [...cur, ...picked])} label={drop} hint={`${what[0].toUpperCase()}${what.slice(1)} — up to ${MAX_FILE_MB} MB each`} />
      <span className="mb-1.5 block text-[12px] font-medium text-muted">{title}</span>
      <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-dashed border-line-strong px-4 py-3 text-[13px] text-muted transition hover:border-brand hover:text-ink">
        <Icon name="paperclip" size={15} />
        {files.length ? `${files.length} file${files.length > 1 ? "s" : ""} attached — add more` : `${canDrop ? "Drag files here or click" : "Click to pick files"} — ${what} (up to ${MAX_FILE_MB} MB each)`}
        <input
          type="file"
          multiple
          className="hidden"
          onChange={(e) => {
            // Copy the files now: clearing the input empties its list before React runs the update
            const picked = [...(e.target.files || [])];
            e.target.value = "";
            setFiles((cur) => [...cur, ...picked]);
          }}
        />
      </label>
      {files.length > 0 && (
        <ul className="mt-2 flex flex-col gap-1">
          {files.map((file, i) => (
            <li key={`${file.name}-${i}`} className="flex items-center gap-2 rounded-lg bg-panel-2 px-3 py-1.5 text-[12.5px]">
              <Icon name="file" size={13} className="text-muted" />
              <span className="min-w-0 flex-1 truncate">{file.name}</span>
              <span className="text-faint">{file.size > 1048576 ? `${(file.size / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(file.size / 1024))} KB`}</span>
              <button type="button" aria-label="Remove" onClick={() => setFiles((cur) => cur.filter((_, j) => j !== i))} className="text-faint hover:text-rose-400">
                <Icon name="x" size={12} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
