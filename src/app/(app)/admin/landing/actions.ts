"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export type TestimonialResult = { status: "idle" | "saved" | "error"; message?: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function requireAdmin() {
  const viewer = await requireStaff();
  if (!viewer.isAdmin) redirect("/admin");
  return viewer;
}

function refresh() {
  revalidatePath("/admin/landing");
  revalidatePath("/");
}

const text = (formData: FormData, key: string) => String(formData.get(key) ?? "").trim();

export async function addTestimonial(_prev: TestimonialResult, formData: FormData): Promise<TestimonialResult> {
  const viewer = await requireAdmin();
  const quote = text(formData, "quote");
  const name = text(formData, "name");
  const role = text(formData, "role");
  const company = text(formData, "company");
  if (!quote || quote.length > 400) return { status: "error", message: "Add the quote, in up to 400 characters." };
  if (!name || name.length > 80) return { status: "error", message: "Add the name of the person who said it." };
  if (role.length > 80 || company.length > 80) return { status: "error", message: "Keep the role and company to 80 characters each." };

  const supabase = await createClient();
  const { data: last } = await supabase.from("landing_testimonials").select("sort").order("sort", { ascending: false }).limit(1).maybeSingle();
  const { error } = await supabase.from("landing_testimonials").insert({
    quote,
    name,
    role: role || null,
    company: company || null,
    sort: (last?.sort ?? 0) + 1,
    created_by: viewer.id,
  });
  if (error) return { status: "error", message: "We couldn't save that quote. Try again." };
  refresh();
  return { status: "saved", message: "Saved. It stays hidden until you show it." };
}

export async function setTestimonialVisible(formData: FormData): Promise<void> {
  await requireAdmin();
  const id = String(formData.get("id") ?? "");
  if (!UUID.test(id)) return;
  const supabase = await createClient();
  await supabase.from("landing_testimonials").update({ visible: formData.get("visible") === "true" }).eq("id", id);
  refresh();
}

export async function deleteTestimonial(formData: FormData): Promise<void> {
  await requireAdmin();
  const id = String(formData.get("id") ?? "");
  if (!UUID.test(id)) return;
  const supabase = await createClient();
  await supabase.from("landing_testimonials").delete().eq("id", id);
  refresh();
}
