"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireViewer } from "@/lib/auth";
import { emailBookingConfirmed, loadBooking, openTimeBlock, openTimeBlockMessage } from "@/lib/bookings";
import { createAdminClient } from "@/lib/supabase/admin";
import type { BookResult } from "@/app/book/[id]/actions";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// A member books one of a recruiter's open times. The database checks the time is still open, the
// recruiter's company is active, the student's team is one that company may see, and nobody is double booked.
export async function bookOpenTime(_prev: BookResult, formData: FormData): Promise<BookResult> {
  const viewer = await requireViewer();
  if (viewer.accountType !== "member" || viewer.status !== "active") return { status: "error", message: "Only active LHR members can book." };
  const recruiter = String(formData.get("recruiter") ?? "");
  const slot = String(formData.get("slot") ?? "");
  const startsAt = new Date(slot);
  if (!UUID.test(recruiter)) return { status: "error", message: "This recruiter isn't taking bookings right now." };
  if (!slot || Number.isNaN(startsAt.getTime())) return { status: "error", message: "Pick one of the times." };

  const block = await openTimeBlock(viewer.id, viewer.team);
  if (block) return { status: "error", message: openTimeBlockMessage(block) };

  const { data, error } = await createAdminClient().rpc("book_open_time", { p_recruiter: recruiter, p_student: viewer.id, p_starts_at: startsAt.toISOString() });
  if (error) {
    if (error.code === "23P01" || error.message.startsWith("That time isn't open")) return { status: "error", message: "That time was just taken. Pick another." };
    if (error.message.startsWith("You already have a time")) return { status: "error", message: "You already have a time booked with this recruiter. Open it from your Meetings page to change it." };
    if (error.message.startsWith("This recruiter isn't taking")) return { status: "error", message: "This recruiter isn't taking bookings right now." };
    return { status: "error", message: "We couldn't book that time. Try again in a minute." };
  }
  const id = data as string;
  const booking = await loadBooking(id);
  if (booking) await emailBookingConfirmed(booking, false);
  revalidatePath("/meetings");
  revalidatePath("/partner/calendar");
  redirect(`/book/${id}`);
}
