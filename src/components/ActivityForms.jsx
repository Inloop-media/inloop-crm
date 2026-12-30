"use client";
import { useState, useTransition } from "react";
import { addApps, addToTrial, agreeAndGetCode, rateApp, removeApp, removeFromTrial, stopSharing, takeBreak } from "@/app/(crm)/activity/actions";
import { BREAKS, RATINGS } from "@/lib/activityRules";

/** Runs a server action, keeps its error, says when it's busy. */
function useAction() {
  const [busy, start] = useTransition();
  const [error, setError] = useState("");
  const run = (fn, done) =>
    start(async () => {
      setError("");
      const r = await fn().catch(() => ({ ok: false, error: "No connection. Try again." }));
      if (!r?.ok) return setError(r?.error || "That didn't work. Try again.");
      done?.(r);
    });
  return { busy, error, run };
}
const Err = ({ children }) => (children ? <p className="mt-2 text-[13px] text-rose-400">{children}</p> : null);

/** On your own day, while clocked in: go on a break. Coming back is the button in the top bar. */
export function BreakPicker() {
  const { busy, error, run } = useAction();
  return (
    <div>
      <select aria-label="Take a break" className="field w-auto py-1.5 text-[13px]" value="" disabled={busy} onChange={(e) => e.target.value && run(() => takeBreak(e.target.value))}>
        <option value="">{busy ? "One moment…" : "Take a break"}</option>
        {Object.entries(BREAKS).map(([k, label]) => (
          <option key={k} value={k}>
            {label}
          </option>
        ))}
      </select>
      <Err>{error}</Err>
    </div>
  );
}

/** Admin: one app, three choices. */
export function RateRow({ kind, name, team, rating, canRemove }) {
  const { busy, error, run } = useAction();
  return (
    <div>
      <div role="group" aria-label={`What ${name} counts as`} className={`flex gap-1 ${busy ? "opacity-60" : ""}`}>
        {RATINGS.map((r) => {
          const on = r.value === rating;
          return (
            <button key={r.value} type="button" aria-pressed={on} disabled={busy || on} onClick={() => run(() => rateApp({ kind, name, team, rating: r.value }))} className={`rounded-full border px-3 py-1 text-xs transition ${on ? "font-medium" : "border-line text-muted hover:text-ink"}`} style={on ? { borderColor: r.tone, color: r.tone, background: `${r.tone}1a` } : undefined}>
              {r.label}
            </button>
          );
        })}
        {canRemove && (
          <button type="button" aria-label={`Remove ${name} from the list`} disabled={busy} onClick={() => run(() => removeApp({ kind, name, team }))} className="px-2 text-xs text-muted hover:text-ink">
            Remove
          </button>
        )}
      </div>
      <Err>{error}</Err>
    </div>
  );
}

/** Admin: write a team's list down. */
export function AddApps({ team, teamName }) {
  const { busy, error, run } = useAction();
  const [names, setNames] = useState("");
  const [rating, setRating] = useState(1);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        run(() => addApps({ names, team, rating }), () => setNames(""));
      }}
    >
      <label className="label" htmlFor="add-apps">
        Apps or websites for {teamName}
      </label>
      <textarea id="add-apps" rows={2} className="field w-full" placeholder="Photoshop, canva.com, behance.net" value={names} onChange={(e) => setNames(e.target.value)} />
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <select aria-label="They count as" className="field w-auto" value={rating} onChange={(e) => setRating(Number(e.target.value))}>
          {RATINGS.map((r) => (
            <option key={r.value} value={r.value}>
              {r.label}
            </option>
          ))}
        </select>
        <button className="btn-primary" disabled={busy || !names.trim()}>
          {busy ? "Adding…" : "Add"}
        </button>
      </div>
      <Err>{error}</Err>
    </form>
  );
}

export function AddPerson({ people }) {
  const { busy, error, run } = useAction();
  const [id, setId] = useState("");
  return (
    <div>
      <div className="flex flex-wrap gap-2">
        <select aria-label="Person to add" className="field max-w-xs" value={id} onChange={(e) => setId(e.target.value)}>
          <option value="">Pick a person</option>
          {people.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <button type="button" className="btn-primary" disabled={!id || busy} onClick={() => run(() => addToTrial(id), () => setId(""))}>
          {busy ? "Adding…" : "Add to trial"}
        </button>
      </div>
      <Err>{error}</Err>
    </div>
  );
}

export function RemovePerson({ id, name }) {
  const { busy, error, run } = useAction();
  const [sure, setSure] = useState(false);
  return (
    <div className="text-right">
      {sure ? (
        <span className="inline-flex gap-2">
          <button type="button" className="btn-ghost btn-sm" disabled={busy} onClick={() => setSure(false)}>
            Keep
          </button>
          <button type="button" className="btn-brand btn-sm" disabled={busy} onClick={() => run(() => removeFromTrial(id))}>
            {busy ? "Removing…" : "Yes, remove"}
          </button>
        </span>
      ) : (
        <button type="button" aria-label={`Remove ${name} from the trial`} className="btn-ghost btn-sm" onClick={() => setSure(true)}>
          Remove
        </button>
      )}
      <Err>{error}</Err>
    </div>
  );
}

function CopyLine({ text, label }) {
  const [done, setDone] = useState(false);
  return (
    <div className="well flex items-center gap-3 p-3">
      <code className="min-w-0 flex-1 break-all font-mono text-[12.5px]">{text}</code>
      <button
        type="button"
        aria-label={`Copy ${label}`}
        className="btn-ghost btn-sm"
        onClick={() =>
          navigator.clipboard.writeText(text).then(
            () => setDone(true),
            () => {},
          )
        }
      >
        {done ? "Copied" : "Copy"}
      </button>
    </div>
  );
}

const STEPS = {
  mac: {
    open: "Open Terminal (press ⌘ and Space, type Terminal, press Enter). Paste this line and press Enter:",
    run: "curl -fsSL https://inloophub.com/tracker/mac.sh | bash",
    remove: "curl -fsSL https://inloophub.com/tracker/mac.sh | bash -s remove",
    allow: "Drag it into Applications and open it from there. When your Mac asks, allow it under Privacy & Security, then Accessibility. If it asks to control your browser, press Allow. So it starts with your Mac, add it under System Settings, General, Login Items.",
  },
  windows: {
    open: "Open PowerShell from the Start menu. Paste this line and press Enter:",
    run: "irm https://inloophub.com/tracker/windows.txt | iex",
    remove: "$env:LOOP_REMOVE=1; irm https://inloophub.com/tracker/windows.txt | iex; $env:LOOP_REMOVE=$null",
    allow: "Open ActivityWatch once. After that it starts by itself with Windows.",
  },
};

function Step({ n, title, children }) {
  return (
    <li className="grid grid-cols-[32px_minmax(0,1fr)] gap-3">
      <span className="solid grid h-8 w-8 place-items-center rounded-full text-[13px] font-medium">{n}</span>
      <div className="min-w-0 space-y-2.5 pt-1.5 text-[14px]">
        <p className="font-medium">{title}</p>
        {children}
      </div>
    </li>
  );
}

/** The person's own page: agree, get a code, set the computer up. Also where they stop. */
export function MySetup({ agreed, connected }) {
  const { busy, error, run } = useAction();
  const [tick, setTick] = useState(agreed);
  const [code, setCode] = useState("");
  const [os, setOs] = useState("mac");
  const [sure, setSure] = useState(false);
  const s = STEPS[os];
  return (
    <>
      {!code && (
        <section className="card p-6">
          {!agreed && (
            <label className="mb-4 flex cursor-pointer items-start gap-3 text-[14px]">
              <input type="checkbox" className="mt-1 h-4 w-4" checked={tick} onChange={(e) => setTick(e.target.checked)} />
              <span>I have read this, and I agree to share my work activity during the trial. I can stop any time from this page.</span>
            </label>
          )}
          <button type="button" className="btn-primary" disabled={!tick || busy} onClick={() => run(() => agreeAndGetCode(true), (r) => setCode(r.code))}>
            {busy ? "One moment…" : agreed ? "Get a new code" : "Agree and get my code"}
          </button>
          {agreed && <p className="mt-3 text-[13px] text-muted">{connected ? "Your computer is connected. A new code stops the old one." : "You have agreed, but no computer has sent anything yet."}</p>}
          <Err>{error}</Err>
        </section>
      )}
      {code && (
        <section className="card p-6">
          <nav className="seg mb-6">
            {[["mac", "Mac"], ["windows", "Windows"]].map(([k, label]) => (
              <button key={k} type="button" data-on={os === k} aria-pressed={os === k} className="seg-item" onClick={() => setOs(k)}>
                {label}
              </button>
            ))}
          </nav>
          <ol className="space-y-7">
            <Step n={1} title="Install ActivityWatch">
              <p className="text-muted">
                It&apos;s free. Download it from{" "}
                <a className="link" href="https://activitywatch.net/downloads/" target="_blank" rel="noreferrer">
                  activitywatch.net
                </a>
                . {s.allow}
              </p>
            </Step>
            <Step n={2} title={os === "mac" ? "Add its browser extension, if you need it" : "Add its browser extension"}>
              <p className="text-muted">
                {os === "mac" && "Skip this if you only use Chrome, Brave, Firefox or Safari: your Mac already knows the website. "}
                Add it to each browser you work in:{" "}
                <a className="link" href="https://chromewebstore.google.com/detail/activitywatch-web-watcher/nglaklhklhcoonedhgnpgddginnjdadi" target="_blank" rel="noreferrer">
                  Chrome, Edge or Brave
                </a>{" "}
                or{" "}
                <a className="link" href="https://addons.mozilla.org/en-US/firefox/addon/aw-watcher-web/" target="_blank" rel="noreferrer">
                  Firefox
                </a>
                {os === "mac" ? "." : ". Without it, Loop can't tell Canva from YouTube."}
              </p>
            </Step>
            <Step n={3} title="Connect it to Loop">
              <p className="text-muted">{s.open}</p>
              <CopyLine text={s.run} label="the setup line" />
              <p className="text-muted">When it asks for your code, paste this. It is shown only once, and it is only for you:</p>
              <CopyLine text={code} label="your code" />
            </Step>
            <Step n={4} title="Clock in when you start work">
              <p className="text-muted">Refresh Loop: the button is at the top of every page. Nothing is counted until you press it, or after you clock out.</p>
            </Step>
          </ol>
        </section>
      )}
      {agreed && (
        <section className="card p-6">
          <h2 className="text-[15px] font-medium">Stop sharing</h2>
          <p className="mt-1 text-[13px] text-muted">Loop stops accepting anything from your computer straight away. Then run this on the computer to remove the sender:</p>
          <div className="my-3 space-y-2">
            <CopyLine text={STEPS.mac.remove} label="the Mac remove line" />
            <CopyLine text={STEPS.windows.remove} label="the Windows remove line" />
          </div>
          {sure ? (
            <span className="inline-flex gap-2">
              <button type="button" className="btn-ghost btn-sm" onClick={() => setSure(false)}>
                Keep sharing
              </button>
              <button type="button" className="btn-brand btn-sm" disabled={busy} onClick={() => run(stopSharing, () => window.location.reload())}>
                {busy ? "Stopping…" : "Yes, stop"}
              </button>
            </span>
          ) : (
            <button type="button" className="btn-ghost btn-sm" onClick={() => setSure(true)}>
              Stop sharing
            </button>
          )}
        </section>
      )}
    </>
  );
}
