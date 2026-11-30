"use server";

import { revalidatePath } from "next/cache";
import { bookingAccess, emailBookingCancelled, emailBookingConfirmed, loadBooking } from "@/lib/bookings";
import { createAdminClient } from "@/lib/supabase/admin";

export type BookResult = { status: "idle" | "saved" | "error"; message?: string };

// Each action checks the link token (or the signed-in owner) again: the page's check isn't enough,
// since a server action can be called directly.

export async function pickTime(_prev: BookResult, formData: FormData): Promise<BookResult> {
  const id = String(formData.get("id") ?? "");
  const access = await bookingAccess(id, String(formData.get("as") ?? ""), String(formData.get("t") ?? ""));
  if (!access || access.party !== "student") return { status: "error", message: "This link isn't valid any more. Open the latest email from LHR Careers." };
  const slot = String(formData.get("slot") ?? "");
  const startsAt = new Date(slot);
  if (!slot || Number.isNaN(startsAt.getTime())) return { status: "error", message: "Pick one of the times." };

  const wasConfirmed = access.booking.status === "confirmed";
  const { error } = await createAdminClient().rpc("confirm_booking", { p_booking: id, p_starts_at: startsAt.toISOString() });
  if (error) {
    // 23P01 is the double-booking guard: someone else took the slot a moment ago.
    if (error.code === "23P01" || error.message.startsWith("That time isn't open")) return { status: "error", message: "That time was just taken. Pick another." };
    if (error.message.startsWith("This invitation has expired")) return { status: "error", message: "This invitation has expired. Ask the recruiter to send a new one." };
    if (error.message.startsWith("This meeting was cancelled")) return { status: "error", message: "This meeting was cancelled." };
    if (error.message.startsWith("This meeting has already happened")) return { status: "error", message: "This meeting has already happened." };
    if (error.message.startsWith("This invitation is no longer open")) return { status: "error", message: "This invitation is no longer open. Reply to the recruiter's email if you'd still like to talk." };
    return { status: "error", message: "We couldn't book that time. Try again in a minute." };
  }
  const booking = await loadBooking(id);
  if (booking && !(wasConfirmed && booking.startsAt === access.booking.startsAt)) await emailBookingConfirmed(booking, wasConfirmed);
  revalidatePath(`/book/${id}`);
  revalidatePath("/meetings");
  return { status: "saved" };
}

export async function cancelMeeting(_prev: BookResult, formData: FormData): Promise<BookResult> {
  const id = String(formData.get("id") ?? "");
  const access = await bookingAccess(id, String(formData.get("as") ?? ""), String(formData.get("t") ?? ""));
  if (!access) return { status: "error", message: "This link isn't valid any more. Open the latest email from LHR Careers." };
  if (access.booking.status === "cancelled") return { status: "saved" };
  const reason = String(formData.get("reason") ?? "").trim().slice(0, 300);

  const { error } = await createAdminClient().rpc("cancel_booking", { p_booking: id, p_by: access.party, p_reason: reason || null });
  if (error?.message.startsWith("This meeting has already happened")) return { status: "error", message: "This meeting has already happened." };
  if (error) return { status: "error", message: "We couldn't cancel. Try again in a minute." };
  if (access.booking.status === "confirmed") {
    const booking = await loadBooking(id);
    if (booking) await emailBookingCancelled(booking, access.party);
  }
  revalidatePath(`/book/${id}`);
  revalidatePath("/meetings");
  revalidatePath("/partner/calendar");
  return { status: "saved" };
}
