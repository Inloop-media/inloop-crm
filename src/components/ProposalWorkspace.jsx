"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Icon from "@/components/Icon";
import { putFile } from "@/lib/putFile";
import { canAddDoc, canRemoveDoc, canTakeBack, DOC_KINDS, DOCS_EDITABLE, IMAGE_EXT, PROPOSAL_STAGES } from "@/lib/constants";
import { fmtDateTime } from "@/lib/format";
import { addDocument, approveDeck, pickUpBrief, removeDocument, reopenDeck, requestDeckChanges, retryStep, saveCommercials, startUpload, submitForCrl, takeBackDocuments } from "@/app/(crm)/briefs/actions";
import FileThumb from "@/components/FileThumb";

const kb = (n) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

function useAction() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const run = (fn) =>
    start(async () => {
      setError("");
      const res = await fn();
      if (res && !res.ok) setError(res.error || "Something went wrong.");
      else router.refresh();
    });
  return { pending, error, run, setError };
}

/* ------------------------------ Documents ------------------------------ */

function DocSlot({ leadId, def, docs, editable, removable }) {
  const fileRef = useRef(null);
  const [link, setLink] = useState("");
  const [showLink, setShowLink] = useState(false);
  const [progress, setProgress] = useState("");
  const { pending, error, run, setError } = useAction();
  const done = docs.length > 0;
  const isImage = (d) => d.storage_path && IMAGE_EXT.test(d.name || "");
  const images = def.images ? docs.filter(isImage) : [];
  const rows = def.images ? docs.filter((d) => !isImage(d)) : docs;

  const upload = async (files) => {
    setError("");
    let failed = false;
    const fail = (msg) => {
      failed = true;
      setError(msg);
    };
    for (const [i, file] of files.entries()) {
      setProgress(files.length > 1 ? `Uploading ${i + 1} of ${files.length} — ${file.name}…` : `Uploading ${file.name}…`);
      const s = await startUpload(leadId, def.id, file.name, file.size, file.type).catch(() => ({ ok: false, error: "The connection dropped. Try again." }));
      if (!s.ok) {
        fail(s.error);
        break;
      }
      const { error: upErr } = await putFile(s, file);
      if (upErr) {
        fail(upErr.message);
        break;
      }
      const r = await addDocument(leadId, def.id, { path: s.path, name: file.name, size: file.size }).catch(() => ({ ok: false, error: "The connection dropped. Try again." }));
      if (!r.ok) {
        fail(r.error);
        break;
      }
    }
    setProgress("");
    if (fileRef.current) fileRef.current.value = "";
    if (!failed) run(async () => ({ ok: true }));
  };

  return (
    <div id={`doc-${def.id}`} className={`scroll-mt-24 rounded-2xl p-4 transition ${done ? "tint-green" : "well"}`}>
      <div className="flex items-start gap-3">
        <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${done ? "bg-emerald-500 text-white" : "bg-panel text-muted shadow-[var(--card-shadow)]"}`}>
          <Icon name={done ? "check" : "file"} size={15} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-sm font-medium">
            {def.label}
            {def.pdf && <span className="rounded-full bg-panel px-1.5 py-0.5 text-[10px] font-medium text-muted">PDF</span>}
            {def.images && <span className="rounded-full bg-panel px-1.5 py-0.5 text-[10px] font-medium text-muted">Images</span>}
            {def.images && images.length > 0 && <span className="text-xs font-normal text-muted">· {images.length}</span>}
          </div>
          <p className="mt-0.5 text-xs text-muted">{def.help}</p>

          {def.images && images.length > 0 && (
            <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-4">
              {images.map((d) => (
                <div key={d.id} className="group relative aspect-square overflow-hidden rounded-xl bg-panel shadow-[var(--card-shadow)]">
                  <a href={d.href} target="_blank" rel="noreferrer" title={d.name}>
                    <FileThumb f={{ ...d, storage_path: d.storage_path || "file" }} className="h-full w-full" />
                  </a>
                  {removable && (
                    <button
                      onClick={() => run(() => removeDocument(d.id))}
                      disabled={pending}
                      title="Remove"
                      className="absolute right-1.5 top-1.5 grid h-6 w-6 place-items-center rounded-full bg-black/55 text-white opacity-0 transition hover:bg-rose-500 group-hover:opacity-100 focus:opacity-100"
                    >
                      <Icon name="x" size={12} />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}

          {rows.length > 0 && (
            <ul className="mt-3 flex flex-col gap-1.5">
              {rows.map((d) => (
                <li key={d.id} className="flex items-center gap-2 rounded-xl bg-panel px-3 py-2 text-xs shadow-[var(--card-shadow)]">
                  <Icon name={d.storage_path ? "file" : "link"} size={13} className="text-muted" />
                  <a href={d.href} target="_blank" rel="noreferrer" className="min-w-0 flex-1 truncate hover:text-brand">
                    {d.name}
                  </a>
                  {d.size > 0 && <span className="shrink-0 text-faint">{kb(d.size)}</span>}
                  {removable && (
                    <button
                      onClick={() => run(() => removeDocument(d.id))}
                      disabled={pending}
                      title="Remove"
                      className="grid h-6 w-6 shrink-0 place-items-center rounded-full text-faint hover:bg-panel-2 hover:text-rose-400"
                    >
                      <Icon name="x" size={12} />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}

          {editable && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <input
                ref={fileRef}
                type="file"
                multiple={!def.pdf}
                accept={def.pdf ? "application/pdf,.pdf" : def.images ? "image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp" : undefined}
                className="hidden"
                onChange={(e) => e.target.files?.length && upload([...e.target.files])}
              />
              <button onClick={() => fileRef.current?.click()} disabled={Boolean(progress) || pending} className="btn-ghost btn-sm">
                <Icon name="upload" size={13} /> {progress ? "Uploading…" : def.images ? (images.length ? "Add more images" : "Upload images") : "Upload file"}
              </button>
              {!def.pdf && !def.images && (
                <button onClick={() => setShowLink((v) => !v)} className="px-1 text-xs text-muted hover:text-ink">
                  or add a link
                </button>
              )}
            </div>
          )}
          {editable && showLink && (
            <form
              className="mt-2 flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                run(async () => {
                  const r = await addDocument(leadId, def.id, { url: link }).catch(() => ({ ok: false, error: "The connection dropped. Try again." }));
                  if (r.ok) {
                    setLink("");
                    setShowLink(false);
                  }
                  return r;
                });
              }}
            >
              <input value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://drive.google.com/…" className="field bg-panel py-2 text-xs" />
              <button disabled={!link || pending} className="btn-primary btn-sm shrink-0">
                Add
              </button>
            </form>
          )}
          {progress && <p className="mt-2 text-xs text-muted">{progress}</p>}
          {error && <p className="mt-2 text-xs text-rose-400">{error}</p>}
        </div>
      </div>
    </div>
  );
}

/* ------------------------------ Outputs ------------------------------ */

function Deliverable({ label, href, note, icon = "external" }) {
  const ready = Boolean(href);
  return (
    <a
      href={ready ? href : undefined}
      target="_blank"
      rel="noreferrer"
      className={`flex items-center gap-3 rounded-2xl p-4 transition duration-200 ${ready ? "tint-lavender hover:-translate-y-0.5" : "well-empty pointer-events-none"}`}
    >
      <span className={ready ? "icon-tile" : "grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-panel-2 text-faint"}>
        <Icon name={ready ? icon : "clock"} size={15} />
      </span>
      <div className="min-w-0 flex-1">
        <div className={`text-sm font-medium ${ready ? "" : "text-muted"}`}>{label}</div>
        <div className="truncate text-xs text-faint">{ready ? href.replace(/^https?:\/\//, "").split("?")[0] : note}</div>
      </div>
      {ready && <Icon name="external" size={14} className="shrink-0 text-muted" />}
    </a>
  );
}

/* ------------------------------ Review ------------------------------ */

/** The bot's deck is waiting: open the PDF, approve it, or tell the bot what to change. */
function DeckReview({ p, deck, canReview }) {
  const { pending, error, run } = useAction();
  const [feedback, setFeedback] = useState("");
  const [commercials, setCommercials] = useState(p.commercials || "");
  const [editCommercials, setEditCommercials] = useState(false);
  // Something is written: it can only be sent to the bot. Approving would throw it away.
  const written = Boolean(feedback.trim()) || (editCommercials && commercials.trim() !== (p.commercials || "").trim());
  return (
    <section className="tint-lavender rounded-2xl p-5">
      <div className="flex flex-wrap items-center gap-3">
        <span className="icon-tile">
          <Icon name="file" size={16} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-sm font-medium">Proposal deck v{p.revision || 1} is ready for review</div>
          <div className="text-xs text-ink/60">Open the PDF, then approve it or tell the bot what to change.</div>
        </div>
        {deck && (
          <a href={deck.href} target="_blank" rel="noreferrer" className="btn-ghost btn-sm">
            <Icon name="external" size={13} /> Open deck PDF
          </a>
        )}
      </div>

      {canReview ? (
        <>
          <form
            className="mt-4"
            onSubmit={(e) => {
              e.preventDefault();
              run(() => requestDeckChanges(p.lead_id, feedback, editCommercials ? commercials : ""));
            }}
          >
            <label className="label" htmlFor="deck-feedback">
              What should change?
            </label>
            <textarea
              id="deck-feedback"
              rows={4}
              value={feedback}
              onChange={(e) => setFeedback(e.target.value)}
              placeholder={"e.g. Slide 3: make the headline about footfall, not reach.\nCommercials: show website as ₹60,000 one-time.\nAdd a slide on Google Ads."}
              className="field resize-y bg-panel"
            />
            {editCommercials ? (
              <div className="mt-3">
                <label className="label" htmlFor="deck-commercials">
                  Commercials (updated)
                </label>
                <textarea id="deck-commercials" rows={4} value={commercials} onChange={(e) => setCommercials(e.target.value)} className="field resize-y bg-panel" />
              </div>
            ) : (
              <button type="button" onClick={() => setEditCommercials(true)} className="mt-2 text-xs font-medium text-brand hover:underline">
                Also change the commercials
              </button>
            )}
            <div className="mt-4 flex flex-wrap items-center gap-2">
              {written ? (
                <>
                  <button disabled={pending || feedback.trim().length < 3} className="btn-primary">
                    <Icon name="sparkle" size={14} /> {pending ? "Sending…" : "Send changes to the bot"}
                  </button>
                  <span className="text-xs text-ink/60">{feedback.trim().length < 3 ? "Write what should change above." : "To approve the deck as it is, clear what you wrote."}</span>
                </>
              ) : (
                <button type="button" onClick={() => run(() => approveDeck(p.lead_id))} disabled={pending} className="btn-primary">
                  <Icon name="check" size={14} /> Approve deck
                </button>
              )}
            </div>
          </form>
          {error && <p className="mt-2 text-xs text-rose-400">{error}</p>}
        </>
      ) : (
        <p className="mt-3 text-xs text-ink/60">An admin is reviewing the deck.</p>
      )}
    </section>
  );
}

/* ------------------------------ Main ------------------------------ */

export default function ProposalWorkspace({ proposal: p, canPick, canWork, canCommercials }) {
  const stage = PROPOSAL_STAGES[p.stage] || PROPOSAL_STAGES.brief_shared;
  const editable = canWork && DOCS_EDITABLE.includes(p.stage);
  const inputs = DOC_KINDS.map((def) => ({ def, docs: p.docs.filter((d) => d.kind === def.id) }));
  // At least one document; the CRL only runs when both PDFs it reads are there
  const ready = inputs.some((x) => x.docs.length);
  const pdfIn = (kind) => p.docs.some((d) => d.kind === kind && d.storage_path && /\.pdf$/i.test(d.name));
  const withCrl = pdfIn("reference_links") && pdfIn("brand_identity");
  const left = inputs.filter((x) => !x.docs.length).map((x) => x.def.label);
  const outputs = p.docs.filter((d) => d.kind === "output");
  // Newest PDF the proposal bot uploaded (one per version)
  const deck = [...outputs].reverse().find((d) => /\.pdf$/i.test(d.name));
  const job = p.jobs[0];
  const busy = /queued|running/.test(p.stage);
  const { pending, error, run } = useAction();
  const [commercials, setCommercials] = useState(p.commercials || "");
  // "Some documents are missing — send anyway?"
  const [asking, setAsking] = useState(false);
  const send = () => {
    setAsking(false);
    run(() => submitForCrl(p.lead_id));
  };
  const missing = inputs.filter((x) => !x.docs.length).map((x) => x.def);
  const goAdd = () => {
    setAsking(false);
    document.getElementById(`doc-${missing[0].id}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Status line */}
      <div
        className={`flex flex-wrap items-center gap-3 rounded-2xl p-4 text-sm ${stage.error ? "tint-pink" : p.stage === "awaiting_commercials" ? "tint-amber" : "well"}`}
      >
        <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${stage.error ? "bg-rose-500 text-white" : "icon-tile"}`}>
          <Icon name={stage.error ? "alert" : p.stage === "awaiting_commercials" ? "rupee" : p.stage === "done" ? "check" : "sparkle"} size={16} className={busy ? "animate-pulse" : ""} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="font-medium">{stage.label}</div>
          <div className="mt-0.5 text-xs text-ink/60">
            {p.stage === "brief_shared" && "Waiting for a creative strategist to pick this brief up."}
            {p.stage === "picked_up" && `${p.strategist?.name || "The strategist"} is collecting the documents.`}
            {p.stage === "crl_queued" && "Waiting for the Mac worker to pick it up — it runs when the Mac is on."}
            {p.stage === "crl_running" && (job?.progress || "The CRL bot is downloading the references and building the page.")}
            {p.stage === "awaiting_commercials" && (p.crl_url ? "CRL is ready. An admin needs to enter the commercials for the proposal deck." : "No CRL for this one. An admin needs to enter the commercials for the proposal deck.")}
            {p.stage === "proposal_queued" && "Waiting for the Mac worker to pick up the proposal job."}
            {p.stage === "proposal_running" && (job?.progress || "The proposal bot is building the deck.")}
            {p.stage === "proposal_review" && `Deck v${p.revision || 1} is waiting for an admin to approve it or ask for changes.`}
            {p.stage === "done" && `Delivered ${fmtDateTime(p.done_at)}.`}
            {stage.error && (p.error || "The bot reported an error.")}
          </div>
        </div>
        {canCommercials && p.stage === "done" && (
          <button onClick={() => run(() => reopenDeck(p.lead_id))} disabled={pending} className="btn-ghost">
            {pending ? "One moment…" : "Ask for changes"}
          </button>
        )}
        {canPick && (
          <button onClick={() => run(() => pickUpBrief(p.lead_id))} disabled={pending} className="btn-primary">
            {pending ? "Picking up…" : "Pick up this brief"}
          </button>
        )}
        {canWork && canTakeBack(p) && (
          <button onClick={() => run(() => takeBackDocuments(p.lead_id))} disabled={pending} className="btn-ghost">
            {pending ? "One moment…" : "Undo & edit documents"}
          </button>
        )}
        {stage.error && (p.stage === "crl_failed" ? canWork : canCommercials) && (
          <button onClick={() => run(() => retryStep(p.lead_id))} disabled={pending} className="btn-ghost">
            Retry
          </button>
        )}
      </div>

      {/* Documents */}
      <section>
        <div className="mb-3 flex items-center justify-between gap-3">
          <h3 className="flex items-center gap-2 text-sm font-medium">
            Documents <span className="code">{inputs.filter((x) => x.docs.length).length}/4</span>
          </h3>
          {editable && (
            <button onClick={() => (missing.length ? setAsking(true) : send())} disabled={!ready || pending} className="btn-primary">
              <Icon name="sparkle" size={14} />
              {pending ? "Sending…" : p.stage === "crl_failed" ? "Send for build again" : "Send for build"}
            </button>
          )}
        </div>
        {editable && asking && missing.length > 0 && (
          <div role="alert" className="tint-amber mb-3 flex flex-wrap items-center gap-3 rounded-2xl p-4 text-sm">
            <div className="min-w-0 flex-1">
              <div className="font-medium">Not added yet: {left.join(", ")}</div>
              <div className="mt-0.5 text-xs text-ink/60">
                {withCrl ? "Send it for build anyway?" : "No CRL will be built without both the reference-links and brand-identity PDFs. Send anyway?"}
                {left.includes("Creatives") && " Creatives can still be added until the deck starts building."}
              </div>
            </div>
            <button onClick={goAdd} className="btn-primary">
              {missing.length === 1 ? `Add ${missing[0].label.toLowerCase()}` : "Add documents"}
            </button>
            <button onClick={send} disabled={pending} className="btn-ghost">
              Send anyway
            </button>
          </div>
        )}
        {!canWork && p.docs.filter((d) => d.kind !== "output").length === 0 ? (
          <p className="well-empty px-4 py-6 text-center text-sm text-muted">No documents yet.</p>
        ) : (
          <div className="grid gap-2.5 md:grid-cols-2">
            {inputs.map(({ def, docs }) => (
              <DocSlot key={def.id} leadId={p.lead_id} def={def} docs={docs} editable={canWork && canAddDoc(p.stage, def.id)} removable={canWork && canRemoveDoc(p.stage, def.id)} />
            ))}
          </div>
        )}
        {!editable && canWork && left.includes("Creatives") && canAddDoc(p.stage, "creatives") && (
          <p className="mt-2 text-xs text-muted">No creatives yet — you can add them until the deck starts building.</p>
        )}
        {editable && (
          <p className="mt-2 text-xs text-muted">
            {!ready
              ? "Upload the documents this proposal needs — not all 4 are required."
              : `${withCrl ? "The CRL will be built (reference links + brand identity PDFs are in)." : "No CRL for this one — it needs both the reference-links and the brand-identity PDF."}${left.length ? ` Left out of the proposal: ${left.join(", ")}.` : ""}`}
          </p>
        )}
      </section>

      {/* Commercials */}
      {(p.commercials || (canCommercials && ["awaiting_commercials", "proposal_failed"].includes(p.stage))) && (
        <section className="tint-amber rounded-2xl p-5">
          <h3 className="flex items-center gap-2.5 text-sm font-medium">
            <span className="icon-tile h-8 w-8 rounded-lg"><Icon name="rupee" size={14} /></span> Commercials
          </h3>
          {canCommercials && ["awaiting_commercials", "proposal_failed"].includes(p.stage) ? (
            <form
              className="mt-3"
              onSubmit={(e) => {
                e.preventDefault();
                run(() => saveCommercials(p.lead_id, commercials));
              }}
            >
              <textarea
                rows={5}
                value={commercials}
                onChange={(e) => setCommercials(e.target.value)}
                placeholder={"Retainer: ₹1,50,000 / month\nScope: 12 reels, 8 statics, 2 shoots…\nPayment terms: 50% advance"}
                className="field resize-y bg-panel"
              />
              <div className="mt-2 flex items-center gap-3">
                <button disabled={!commercials.trim() || pending} className="btn-primary">
                  {pending ? "Starting…" : "Save & build proposal"}
                </button>
                <span className="text-xs text-ink/60">The proposal bot starts as soon as these are saved.</span>
              </div>
            </form>
          ) : (
            <p className="mt-2 whitespace-pre-wrap text-sm text-ink/85">{canCommercials ? p.commercials : "Entered by the admin."}</p>
          )}
        </section>
      )}

      {p.stage === "proposal_review" && <DeckReview p={p} deck={deck} canReview={canCommercials} />}

      {/* Deliverables */}
      <section>
        <h3 className="mb-3 text-sm font-medium">Deliverables</h3>
        <div className="grid gap-2.5 md:grid-cols-2">
          <Deliverable label="CRL" href={p.crl_url} note="Built from the reference links + identity" />
          <Deliverable
            label={p.stage === "done" ? "Proposal deck" : "Proposal deck (draft)"}
            href={p.deck_url || (["proposal_review", "done"].includes(p.stage) ? deck?.href : "")}
            note="After the CRL + commercials"
            icon="sparkle"
          />
        </div>
        {outputs.length > 0 && (
          <ul className="mt-3 flex flex-col gap-1.5">
            {outputs.map((d) => (
              <li key={d.id}>
                <a href={d.href} target="_blank" rel="noreferrer" className="well flex items-center gap-2 px-3.5 py-2.5 text-xs transition hover:bg-panel-3">
                  <Icon name="file" size={13} className="text-muted" />
                  <span className="min-w-0 flex-1 truncate">{d.name}</span>
                  {d.size > 0 && <span className="text-faint">{kb(d.size)}</span>}
                </a>
              </li>
            ))}
          </ul>
        )}
      </section>

      {error && <p className="text-sm text-rose-400">{error}</p>}
    </div>
  );
}
