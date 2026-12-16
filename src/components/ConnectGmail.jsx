"use client";
// Gives the CRM permission to send email from your own Gmail (and keeps Calendar working). Comes back to this page.
import { useState } from "react";
import { createClient } from "@/lib/supabase/browser";

// Send, plus read — the CRM only opens the threads it started, to show the client's replies on the lead
const SCOPES = "https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/gmail.readonly";

export default function ConnectGmail({ className = "btn-primary btn-sm", children = "Connect Gmail" }) {
  const [busy, setBusy] = useState(false);
  const connect = async () => {
    setBusy(true);
    document.cookie = `crm_next=${encodeURIComponent(window.location.pathname + window.location.search)}; path=/; max-age=600; samesite=lax`;
    const { error } = await createClient().auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: `${window.location.origin}/auth/callback`,
        scopes: SCOPES,
        queryParams: { access_type: "offline", prompt: "consent", include_granted_scopes: "true" },
      },
    });
    if (error) setBusy(false);
  };
  return (
    <button type="button" onClick={connect} disabled={busy} className={className}>
      {busy ? "Opening Google…" : children}
    </button>
  );
}
