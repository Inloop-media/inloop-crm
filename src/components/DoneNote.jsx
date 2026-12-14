import Icon from "@/components/Icon";

/** What just happened, shown the moment a button is tapped while the server saves it. */
export default function DoneNote({ children, big = false }) {
  return (
    <p role="status" className={`flex items-center gap-1.5 font-medium text-emerald-600 dark:text-emerald-400 ${big ? "justify-center rounded-xl bg-emerald-500/10 px-4 py-3 text-[13px]" : "py-1.5 text-xs"}`}>
      <Icon name="check" size={big ? 14 : 13} /> {children}
    </p>
  );
}
