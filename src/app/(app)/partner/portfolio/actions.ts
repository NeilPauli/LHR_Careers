"use server";

import { revalidatePath } from "next/cache";
import { requireActivePartner } from "@/lib/auth";
import { emailPartnerWelcome } from "@/lib/notify";
import { companyFor } from "@/lib/partner";
import { createClient } from "@/lib/supabase/server";

export type PortfolioResult = { status: "idle" | "saved" | "error"; message?: string; fieldErrors?: Record<string, string> };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// The database's refusals here are written to be shown as they are.
const SHOWN = ["You've used", "A company with that name", "That email", "That isn't", "Enter the company", "Someone has already"];

// A VC firm's recruiter invites a portfolio company and its first recruiter. The database checks
// that the caller is at a VC Partner and has a place left.
export async function invitePortfolioCompany(_prev: PortfolioResult, formData: FormData): Promise<PortfolioResult> {
  const viewer = await requireActivePartner();
  const firm = await companyFor(viewer.id);
  if (firm?.kind !== "vc") return { status: "error", message: "Only VC Partners can invite portfolio companies." };

  const name = String(formData.get("name") ?? "").trim();
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const fieldErrors: Record<string, string> = {};
  if (!name) fieldErrors.name = "Enter the company's name.";
  else if (name.length > 160) fieldErrors.name = "That name is too long.";
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) fieldErrors.email = "Enter their recruiter's email address.";
  if (Object.keys(fieldErrors).length) return { status: "error", fieldErrors };

  const supabase = await createClient();
  const { error } = await supabase.rpc("invite_portfolio_company", { p_name: name, p_email: email });
  if (error) {
    const known = SHOWN.some((start) => error.message.startsWith(start));
    return { status: "error", message: known ? `${error.message}.` : "We couldn't send that invite. Try again in a minute." };
  }

  await emailPartnerWelcome(email, name, "invited", firm.name);
  revalidatePath("/partner/portfolio");
  return { status: "saved", message: `Invited ${email} for ${name}. We emailed them a sign-in link.` };
}

export async function cancelPortfolioInvite(formData: FormData): Promise<void> {
  await requireActivePartner();
  const id = String(formData.get("companyId") ?? "");
  if (!UUID.test(id)) return;
  const supabase = await createClient();
  await supabase.rpc("cancel_portfolio_invite", { p_company: id });
  revalidatePath("/partner/portfolio");
}
