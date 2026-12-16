// Campaigns under a brand (migration 049). A task can belong to one; the Tasks page counts each campaign's work.
import { db } from "@/lib/supabase/server";

/** Every campaign (a few dozen at most), newest first. [] until migration 049 is run. */
export async function listCampaigns() {
  const { data, error } = await db().from("campaigns").select("id, brand_id, name, starts_on, ends_on, status, created_at").order("created_at", { ascending: false });
  return error ? [] : data || [];
}

/** The campaign if it belongs to this brand, else null. */
export async function campaignOf(brandId, campaignId) {
  if (!campaignId) return null;
  const { data } = await db().from("campaigns").select("id, brand_id, name").eq("id", campaignId).maybeSingle();
  return data && data.brand_id === brandId ? data : null;
}
