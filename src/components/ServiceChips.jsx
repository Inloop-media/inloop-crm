"use client";
// Pick one or more services for a lead, as chips. The value is kept as "A, B" (same as leads.service).
import Icon from "@/components/Icon";
import { SERVICES, joinServices, splitServices } from "@/lib/constants";

export default function ServiceChips({ value = "", onChange, name, disabled = false }) {
  const picked = splitServices(value);
  // Keep an older free-text service listed so it isn't lost
  const options = [...SERVICES, ...picked.filter((s) => !SERVICES.includes(s))];
  const toggle = (s) => onChange(joinServices(picked.includes(s) ? picked.filter((x) => x !== s) : [...picked, s]));
  return (
    <div>
      {name && <input type="hidden" name={name} value={joinServices(picked)} />}
      <div className="flex flex-wrap gap-1.5">
        {options.map((s) => {
          const on = picked.includes(s);
          return (
            <button
              key={s}
              type="button"
              disabled={disabled}
              onClick={() => toggle(s)}
              aria-pressed={on}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[12.5px] transition disabled:opacity-50 ${on ? "border-brand bg-brand/10 text-brand" : "border-line text-muted hover:border-line-strong hover:text-ink"}`}
            >
              {on && <Icon name="check" size={12} />} {s}
            </button>
          );
        })}
      </div>
      <p className="mt-1.5 text-[11.5px] text-faint">Pick all that apply.</p>
    </div>
  );
}
