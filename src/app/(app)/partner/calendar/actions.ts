"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireActivePartner } from "@/lib/auth";
import { bookingAccess, emailBookingCancelled, emailBookingInvite, loadBooking } from "@/lib/bookings";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export type CalendarResult = { status: "idle" | "saved" | "error"; message?: string; fieldErrors?: Record<string, string> };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function fieldErrorsOf(error: z.ZodError) {
  const fieldErrors: Record<string, string> = {};
  for (const issue of error.issues) fieldErrors[String(issue.path[0] ?? "form")] ??= issue.message;
  return fieldErrors;
}

// ── Settings ─────────────────────────────────────────────────────────────

const settingsSchema = z.object({
  timezone: z.string().refine((zone) => {
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: zone });
      return true;
    } catch {
      return false;
    }
  }, "Pick a timezone."),
  slot_minutes: z.coerce.number().refine((n) => [15, 20, 30, 45, 60, 90].includes(n), "Pick a length."),
  buffer_minutes: z.coerce.number().int().min(0, "Use 0 to 60 minutes.").max(60, "Use 0 to 60 minutes."),
  min_notice_hours: z.coerce.number().int().min(0, "Use 0 to 168 hours.").max(168, "Use 0 to 168 hours."),
  booking_window_days: z.coerce.number().int().min(1, "Use 1 to 60 days.").max(60, "Use 1 to 60 days."),
  meeting_url: z
    .string()
    .trim()
    .transform((value, ctx) => {
      if (!value) return null;
      const withProtocol = /^https?:\/\//i.test(value) ? value.replace(/^http:/i, "https:") : `https://${value}`;
      try {
        const url = new URL(withProtocol);
        if (!url.hostname.includes(".") || url.toString().length > 500) throw new Error("bad");
        return url.toString();
      } catch {
        ctx.addIssue({ code: "custom", message: "Enter your Zoom, Teams or Meet link, or leave it blank." });
        return z.NEVER;
      }
    }),
  meeting_note: z
    .string()
    .trim()
    .max(300, "Keep this to 300 characters.")
    .transform((value) => value || null),
  meeting_title: z
    .string()
    .transform((value) => value.replace(/\s+/g, " ").trim())
    .pipe(z.string().min(1, "Name your meetings, like Coffee chat.").max(80, "Keep this to 80 characters.")),
  open_to_students: z.string().transform((value) => value === "on"),
});

export async function saveCalendarSettings(_prev: CalendarResult, formData: FormData): Promise<CalendarResult> {
  const viewer = await requireActivePartner();
  const parsed = settingsSchema.safeParse(Object.fromEntries(["timezone", "slot_minutes", "buffer_minutes", "min_notice_hours", "booking_window_days", "meeting_url", "meeting_note", "meeting_title", "open_to_students"].map((key) => [key, String(formData.get(key) ?? "")])));
  if (!parsed.success) return { status: "error", message: "Some fields need a fix before we can save.", fieldErrors: fieldErrorsOf(parsed.error) };
  if (!parsed.data.meeting_url && !parsed.data.meeting_note) {
    return { status: "error", message: "Some fields need a fix before we can save.", fieldErrors: { meeting_url: "Add a meeting link, or say how you'll meet (a phone number, an office)." } };
  }

  const supabase = await createClient();
  const { error } = await supabase.from("partner_calendar_settings").upsert({ user_id: viewer.id, ...parsed.data });
  if (error) return { status: "error", message: "We couldn't save your settings. Try again in a minute." };
  revalidatePath("/partner/calendar");
  revalidatePath("/meetings");
  return { status: "saved" };
}

// ── Weekly hours: the whole week is replaced on save ────────────────────

export async function saveAvailability(_prev: CalendarResult, formData: FormData): Promise<CalendarResult> {
  const viewer = await requireActivePartner();
  const days = formData.getAll("weekday").map(String);
  const starts = formData.getAll("starts").map(String);
  const ends = formData.getAll("ends").map(String);
  if (days.length !== starts.length || days.length !== ends.length || days.length > 42) {
    return { status: "error", message: "Something was off with that form. Refresh and try again." };
  }
  const rows = days.map((day, i) => ({ user_id: viewer.id, weekday: Number(day), starts: starts[i], ends: ends[i] }));
  for (const [i, row] of rows.entries()) {
    if (!Number.isInteger(row.weekday) || row.weekday < 0 || row.weekday > 6 || !TIME.test(row.starts) || !TIME.test(row.ends)) {
      return { status: "error", message: `Row ${i + 1}: pick a day and both times.` };
    }
    if (row.ends <= row.starts) return { status: "error", message: `Row ${i + 1}: the end time has to come after the start.` };
    const overlap = rows.findIndex((other, j) => j < i && other.weekday === row.weekday && other.starts < row.ends && row.starts < other.ends);
    if (overlap !== -1) return { status: "error", message: `Rows ${overlap + 1} and ${i + 1} overlap on the same day. Join them into one window.` };
  }

  const supabase = await createClient();
  const { error: deleteError } = await supabase.from("partner_availability").delete().eq("user_id", viewer.id);
  if (deleteError) return { status: "error", message: "We couldn't save your hours. Try again in a minute." };
  if (rows.length) {
    const { error } = await supabase.from("partner_availability").insert(rows);
    if (error) return { status: "error", message: "We couldn't save your hours. Try again in a minute." };
  }
  revalidatePath("/partner/calendar");
  return { status: "saved" };
}

// ── Time off ─────────────────────────────────────────────────────────────

export async function addTimeOff(_prev: CalendarResult, formData: FormData): Promise<CalendarResult> {
  await requireActivePartner();
  const first = String(formData.get("first") ?? "");
  const last = String(formData.get("last") ?? "") || first;
  const note = String(formData.get("note") ?? "").trim().slice(0, 120);
  if (!DATE.test(first) || !DATE.test(last)) return { status: "error", fieldErrors: { first: "Pick the first day you're away." } };
  if (last < first) return { status: "error", fieldErrors: { last: "The last day comes before the first." } };

  const supabase = await createClient();
  const { error } = await supabase.rpc("add_time_off", { p_first: first, p_last: last, p_note: note || null });
  if (error) return { status: "error", message: "We couldn't add that. Try again in a minute." };
  revalidatePath("/partner/calendar");
  return { status: "saved" };
}

export async function removeTimeOff(formData: FormData): Promise<void> {
  await requireActivePartner();
  const id = String(formData.get("id") ?? "");
  if (!UUID.test(id)) return;
  const supabase = await createClient();
  await supabase.from("partner_time_off").delete().eq("id", id);
  revalidatePath("/partner/calendar");
}

// ── Inviting a student, and cancelling ───────────────────────────────────

export async function inviteToBook(_prev: CalendarResult, formData: FormData): Promise<CalendarResult> {
  const viewer = await requireActivePartner();
  const studentId = String(formData.get("studentId") ?? "");
  // One line: the title ends up in email subjects and the calendar event's name.
  const title = String(formData.get("title") ?? "").replace(/\s+/g, " ").trim();
  const message = String(formData.get("message") ?? "").trim();
  const jobId = String(formData.get("jobId") ?? "");
  if (!UUID.test(studentId) || (jobId && !UUID.test(jobId))) return { status: "error", message: "Something was off with that form. Refresh and try again." };
  const fieldErrors: Record<string, string> = {};
  if (!title) fieldErrors.title = "Say what the meeting is, like Coffee chat.";
  else if (title.length > 120) fieldErrors.title = "Keep this to 120 characters.";
  if (message.length > 1000) fieldErrors.message = "Keep your note to 1,000 characters.";
  if (Object.keys(fieldErrors).length) return { status: "error", fieldErrors };

  // The student has to be someone this recruiter can see: the view decides, as the recruiter.
  const supabase = await createClient();
  const { data: visible } = await supabase.from("resume_book").select("user_id").eq("user_id", studentId).maybeSingle();
  if (!visible) return { status: "error", message: "This student's profile isn't available to you any more." };

  const { data: id, error } = await createAdminClient().rpc("create_booking_invite", {
    p_recruiter: viewer.id,
    p_student: studentId,
    p_title: title,
    p_message: message || null,
    p_job: jobId || null,
  });
  if (error) {
    const known = ["Set your hours", "You've already invited", "Only active Partner"].some((start) => error.message.startsWith(start));
    return { status: "error", message: known ? `${error.message}.` : "We couldn't send the invitation. Try again in a minute." };
  }
  const booking = await loadBooking(String(id));
  if (booking) await emailBookingInvite(booking);
  revalidatePath("/partner/calendar");
  revalidatePath(`/partner/students/${studentId}`);
  return { status: "saved", message: `Invitation sent. ${booking?.student.name.split(" ")[0] ?? "They"} will pick a time, and you'll both get a calendar invite.` };
}

// A recruiter cancels a meeting, or withdraws an invitation nobody has answered.
export async function cancelAsPartner(formData: FormData): Promise<void> {
  await requireActivePartner();
  const id = String(formData.get("id") ?? "");
  const reason = String(formData.get("reason") ?? "").trim().slice(0, 300);
  const access = await bookingAccess(id);
  if (!access || access.party !== "partner" || access.booking.status === "cancelled") return;

  const { error } = await createAdminClient().rpc("cancel_booking", { p_booking: id, p_by: "partner", p_reason: reason || null });
  if (error) return;
  if (access.booking.status === "confirmed") {
    const booking = await loadBooking(id);
    if (booking) await emailBookingCancelled(booking, "partner");
  }
  revalidatePath("/partner/calendar");
}
