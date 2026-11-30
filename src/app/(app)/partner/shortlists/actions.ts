"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireActivePartner } from "@/lib/auth";
import { sendEmail } from "@/lib/email";
import { shortlistSharedEmail } from "@/lib/email-templates";
import { companyFor } from "@/lib/partner";
import { hashShareToken, isFreeMail, newShareToken, sameCompanyDomain, SHARE_DAYS, shareUrl } from "@/lib/shortlists";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export type ShortlistResult = { status: "idle" | "saved" | "error"; message?: string; fieldErrors?: Record<string, string> };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const id = (formData: FormData, key: string) => {
  const value = String(formData.get(key) ?? "");
  return UUID.test(value) ? value : null;
};

export async function createShortlist(_prev: ShortlistResult, formData: FormData): Promise<ShortlistResult> {
  const viewer = await requireActivePartner();
  const company = await companyFor(viewer.id);
  const name = String(formData.get("name") ?? "").replace(/\s+/g, " ").trim();
  if (!name) return { status: "error", fieldErrors: { name: "Name the list, like Summer 2027 interns." } };
  if (name.length > 80) return { status: "error", fieldErrors: { name: "Keep the name to 80 characters." } };
  if (!company) return { status: "error", message: "Your account isn't linked to a Partner company." };

  const supabase = await createClient();
  const { data, error } = await supabase.from("shortlists").insert({ company_id: company.id, created_by: viewer.id, name }).select("id").single();
  if (error || !data) return { status: "error", message: "We couldn't create that list. Try again in a minute." };
  revalidatePath("/partner/shortlists");
  redirect(`/partner/shortlists/${data.id}`);
}

export async function renameShortlist(_prev: ShortlistResult, formData: FormData): Promise<ShortlistResult> {
  await requireActivePartner();
  const listId = id(formData, "listId");
  const name = String(formData.get("name") ?? "").replace(/\s+/g, " ").trim();
  if (!listId) return { status: "error", message: "Something was off with that form. Refresh and try again." };
  if (!name || name.length > 80) return { status: "error", fieldErrors: { name: "Use 1 to 80 characters." } };
  const supabase = await createClient();
  const { error } = await supabase.from("shortlists").update({ name }).eq("id", listId);
  if (error) return { status: "error", message: "We couldn't rename the list. Try again in a minute." };
  revalidatePath(`/partner/shortlists/${listId}`);
  revalidatePath("/partner/shortlists");
  return { status: "saved" };
}

export async function deleteShortlist(formData: FormData): Promise<void> {
  await requireActivePartner();
  const listId = id(formData, "listId");
  if (!listId) return;
  const supabase = await createClient();
  await supabase.from("shortlists").delete().eq("id", listId);
  revalidatePath("/partner/shortlists");
  redirect("/partner/shortlists");
}

// From a student's page: add them to an existing list, or to a new one named here.
export async function addToShortlist(_prev: ShortlistResult, formData: FormData): Promise<ShortlistResult> {
  const viewer = await requireActivePartner();
  const studentId = id(formData, "studentId");
  const chosen = String(formData.get("listId") ?? "");
  const newName = String(formData.get("newName") ?? "").replace(/\s+/g, " ").trim();
  const note = String(formData.get("note") ?? "").trim();
  if (!studentId) return { status: "error", message: "Something was off with that form. Refresh and try again." };
  if (note.length > 500) return { status: "error", fieldErrors: { note: "Keep the note to 500 characters." } };

  const supabase = await createClient();
  let listId = UUID.test(chosen) ? chosen : null;
  if (!listId) {
    if (!newName) return { status: "error", fieldErrors: { newName: "Name the new list." } };
    if (newName.length > 80) return { status: "error", fieldErrors: { newName: "Keep the name to 80 characters." } };
    const company = await companyFor(viewer.id);
    if (!company) return { status: "error", message: "Your account isn't linked to a Partner company." };
    const { data, error } = await supabase.from("shortlists").insert({ company_id: company.id, created_by: viewer.id, name: newName }).select("id").single();
    if (error || !data) return { status: "error", message: "We couldn't create that list. Try again in a minute." };
    listId = data.id as string;
  }

  // Row-level security checks the list is the company's and the student is visible to them. A
  // student already on the list keeps its note unless a new one was written.
  const { error } = note
    ? await supabase
        .from("shortlist_entries")
        .upsert({ shortlist_id: listId, student_id: studentId, note, added_by: viewer.id }, { onConflict: "shortlist_id,student_id" })
    : await supabase
        .from("shortlist_entries")
        .upsert({ shortlist_id: listId, student_id: studentId, added_by: viewer.id }, { onConflict: "shortlist_id,student_id", ignoreDuplicates: true });
  if (error) return { status: "error", message: "We couldn't add them to that list. Try again in a minute." };
  await supabase.from("shortlists").update({ updated_at: new Date().toISOString() }).eq("id", listId);
  revalidatePath(`/partner/students/${studentId}`);
  revalidatePath(`/partner/shortlists/${listId}`);
  revalidatePath("/partner/shortlists");
  return { status: "saved", message: listId };
}

export async function saveEntryNote(_prev: ShortlistResult, formData: FormData): Promise<ShortlistResult> {
  await requireActivePartner();
  const listId = id(formData, "listId");
  const studentId = id(formData, "studentId");
  const note = String(formData.get("note") ?? "").trim();
  if (!listId || !studentId) return { status: "error", message: "Something was off with that form. Refresh and try again." };
  if (note.length > 500) return { status: "error", message: "Keep the note to 500 characters." };
  const supabase = await createClient();
  const { error } = await supabase.from("shortlist_entries").update({ note: note || null }).eq("shortlist_id", listId).eq("student_id", studentId);
  if (error) return { status: "error", message: "We couldn't save the note." };
  revalidatePath(`/partner/shortlists/${listId}`);
  return { status: "saved" };
}

export async function removeFromShortlist(formData: FormData): Promise<void> {
  await requireActivePartner();
  const listId = id(formData, "listId");
  const studentId = id(formData, "studentId");
  if (!listId || !studentId) return;
  const supabase = await createClient();
  await supabase.from("shortlist_entries").delete().eq("shortlist_id", listId).eq("student_id", studentId);
  revalidatePath(`/partner/shortlists/${listId}`);
  revalidatePath("/partner/shortlists");
}

// ── Sharing ──────────────────────────────────────────────────────────────

export async function shareShortlist(_prev: ShortlistResult, formData: FormData): Promise<ShortlistResult> {
  const viewer = await requireActivePartner();
  const listId = id(formData, "listId");
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const note = String(formData.get("note") ?? "").trim();
  if (!listId) return { status: "error", message: "Something was off with that form. Refresh and try again." };
  const fieldErrors: Record<string, string> = {};
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) fieldErrors.email = "Enter your colleague's work email.";
  else if (email === viewer.email.toLowerCase()) fieldErrors.email = "That's your own address. Share with a colleague instead.";
  else if (isFreeMail(email) || !sameCompanyDomain(email, viewer.email)) {
    fieldErrors.email = `Shortlists can only go to colleagues at @${viewer.email.split("@")[1]}. Students shared their details with your company, not with anyone outside it.`;
  }
  if (note.length > 500) fieldErrors.note = "Keep the note to 500 characters.";
  if (Object.keys(fieldErrors).length) return { status: "error", fieldErrors };

  // The list has to be this company's: read it as the recruiter.
  const supabase = await createClient();
  const { data: list } = await supabase.from("shortlists").select("id, name, shortlist_entries(count)").eq("id", listId).maybeSingle();
  if (!list) return { status: "error", message: "That list isn't available any more." };
  const count = (list.shortlist_entries as unknown as { count: number }[])[0]?.count ?? 0;
  if (!count) return { status: "error", message: "Add at least one student before sharing the list." };
  const company = await companyFor(viewer.id);

  const token = newShareToken();
  const { data: share, error } = await createAdminClient()
    .from("shortlist_shares")
    .insert({ shortlist_id: listId, email, note: note || null, token_hash: await hashShareToken(token), created_by: viewer.id })
    .select("id, expires_at")
    .single();
  if (error || !share) return { status: "error", message: "We couldn't share the list. Try again in a minute." };

  await sendEmail(
    email,
    "shortlist_shared",
    shortlistSharedEmail({
      sender: viewer.fullName?.trim() || viewer.email,
      company: company?.name ?? "your company",
      name: list.name as string,
      count,
      url: shareUrl(share.id as string, token),
      expires: new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", timeZone: "America/Chicago" }).format(new Date(share.expires_at as string)),
      note: note || null,
    }),
  );
  revalidatePath(`/partner/shortlists/${listId}`);
  return { status: "saved", message: `Shared with ${email}. The link works for ${SHARE_DAYS} days.` };
}

export async function revokeShare(formData: FormData): Promise<void> {
  await requireActivePartner();
  const shareId = id(formData, "shareId");
  const listId = id(formData, "listId");
  if (!shareId || !listId) return;
  // Only the company's own shares are visible to it; check before revoking with the secret key.
  const supabase = await createClient();
  const { data } = await supabase.from("shortlist_shares").select("id").eq("id", shareId).eq("shortlist_id", listId).maybeSingle();
  if (!data) return;
  await createAdminClient().from("shortlist_shares").update({ revoked_at: new Date().toISOString() }).eq("id", shareId).is("revoked_at", null);
  revalidatePath(`/partner/shortlists/${listId}`);
}
