import "server-only";
import { getViewer } from "@/lib/auth";
import { signBooking, verifyBooking, type BookingParty } from "@/lib/booking-token";
import { BOOKINGS_ADDRESS, sendEmail } from "@/lib/email";
import { bookingCancelledEmail, bookingConfirmedEmail, bookingInviteEmail } from "@/lib/email-templates";
import { publicEnv } from "@/lib/env";
import { buildIcs } from "@/lib/ics";
import { loadStudentProfile, readiness } from "@/lib/student";
import { joinList } from "@/lib/student-options";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

// Bookings: a recruiter invites a student, the student picks one of the recruiter's open times, and
// both get calendar invites by email. The server decides who is asking (signed-in recruiter or
// student, or a signed link from an email) and then acts with the secret key; the database keeps
// times valid and stops double booking.

// Students are in Austin; their emails and pages show Central time unless their browser says otherwise.
export const STUDENT_TIMEZONE = "America/Chicago";

export type BookingStatus = "invited" | "confirmed" | "cancelled";

export type BookingDetail = {
  id: string;
  uid: string;
  status: BookingStatus;
  title: string;
  message: string | null;
  minutes: number;
  startsAt: string | null;
  endsAt: string | null;
  sequence: number;
  expiresAt: string;
  expired: boolean;
  cancelledBy: BookingParty | null;
  cancelReason: string | null;
  company: { id: string; name: string };
  recruiter: { id: string; name: string; email: string; timezone: string };
  student: { id: string; name: string; email: string };
  meetingUrl: string | null;
  meetingNote: string | null;
  jobTitle: string | null;
};

type Row = {
  id: string;
  uid: string;
  status: BookingStatus;
  title: string;
  message: string | null;
  duration_minutes: number;
  starts_at: string | null;
  ends_at: string | null;
  sequence: number;
  expires_at: string;
  cancelled_by: BookingParty | null;
  cancel_reason: string | null;
  company_id: string;
  recruiter_id: string;
  student_id: string;
  partner_companies: { name: string } | null;
  recruiter: { full_name: string | null; email: string } | null;
  student: { profile: { full_name: string | null; email: string } | null } | null;
  jobs: { title: string } | null;
};

const SELECT =
  "id, uid, status, title, message, duration_minutes, starts_at, ends_at, sequence, expires_at, cancelled_by, cancel_reason, company_id, recruiter_id, student_id, partner_companies(name), recruiter:recruiter_id(full_name, email), student:student_id(profile:profiles!students_user_id_fkey(full_name, email)), jobs(title)";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function loadBooking(id: string): Promise<BookingDetail | null> {
  if (!UUID.test(id)) return null;
  const admin = createAdminClient();
  const { data } = await admin.from("bookings").select(SELECT).eq("id", id).maybeSingle();
  const row = data as unknown as Row | null;
  if (!row) return null;
  const { data: settings } = await admin
    .from("partner_calendar_settings")
    .select("timezone, meeting_url, meeting_note")
    .eq("user_id", row.recruiter_id)
    .maybeSingle();
  return {
    id: row.id,
    uid: row.uid,
    status: row.status,
    title: row.title,
    message: row.message,
    minutes: row.duration_minutes,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    sequence: row.sequence,
    expiresAt: row.expires_at,
    expired: row.status === "invited" && new Date(row.expires_at) < new Date(),
    cancelledBy: row.cancelled_by,
    cancelReason: row.cancel_reason,
    company: { id: row.company_id, name: row.partner_companies?.name ?? "A Partner" },
    recruiter: {
      id: row.recruiter_id,
      name: row.recruiter?.full_name?.trim() || row.recruiter?.email || "A recruiter",
      email: row.recruiter?.email ?? "",
      timezone: settings?.timezone ?? STUDENT_TIMEZONE,
    },
    student: {
      id: row.student_id,
      name: row.student?.profile?.full_name?.trim() || row.student?.profile?.email || "A student",
      email: row.student?.profile?.email ?? "",
    },
    meetingUrl: settings?.meeting_url ?? null,
    meetingNote: settings?.meeting_note ?? null,
    jobTitle: row.jobs?.title ?? null,
  };
}

// Who is looking at a booking: the side named by a valid link token, or the signed-in recruiter or
// student it belongs to. Anyone else gets nothing, as if it didn't exist.
export async function bookingAccess(id: string, as?: string, token?: string): Promise<{ booking: BookingDetail; party: BookingParty } | null> {
  const booking = await loadBooking(id);
  if (!booking) return null;
  if (as && token) {
    const party = await verifyBooking(id, as, token);
    if (party) return { booking, party };
  }
  const viewer = await getViewer();
  if (viewer?.status === "active" && !viewer.companyPaused) {
    if (viewer.accountType === "member" && viewer.id === booking.student.id) return { booking, party: "student" };
    if (viewer.accountType === "partner" && viewer.id === booking.recruiter.id) return { booking, party: "partner" };
  }
  return null;
}

// Open start times, as ISO strings.
export async function bookingSlots(id: string): Promise<string[]> {
  const { data, error } = await createAdminClient().rpc("booking_slots", { p_booking: id });
  if (error) return [];
  return ((data ?? []) as string[]).map((slot) => new Date(slot).toISOString());
}

// ── Open times: recruiters any LHR member can book with ─────────────────

export type OpenRecruiter = {
  id: string;
  name: string;
  company: string;
  title: string;
  minutes: number;
  timezone: string;
  note: string | null;
  nextSlot: string | null;
  openCount: number;
};

export async function openRecruiters(studentId: string): Promise<OpenRecruiter[]> {
  const { data, error } = await createAdminClient().rpc("open_time_recruiters", { p_student: studentId });
  if (error) return [];
  return ((data ?? []) as {
    recruiter_id: string;
    name: string;
    company_name: string;
    title: string;
    minutes: number;
    timezone: string;
    meeting_note: string | null;
    next_slot: string | null;
    open_count: number;
  }[]).map((row) => ({
    id: row.recruiter_id,
    name: row.name,
    company: row.company_name,
    title: row.title,
    minutes: row.minutes,
    timezone: row.timezone,
    note: row.meeting_note,
    nextSlot: row.next_slot ? new Date(row.next_slot).toISOString() : null,
    openCount: row.open_count,
  }));
}

// One recruiter's open times for this student, as ISO strings.
export async function recruiterSlots(recruiterId: string, studentId: string, minutes: number): Promise<string[]> {
  if (!UUID.test(recruiterId)) return [];
  const { data, error } = await createAdminClient().rpc("recruiter_slots", { p_recruiter: recruiterId, p_student: studentId, p_minutes: minutes });
  if (error) return [];
  return ((data ?? []) as string[]).map((slot) => new Date(slot).toISOString());
}

export async function bookingUrl(id: string, party: BookingParty) {
  return `${publicEnv.siteUrl}/book/${id}?as=${party}&t=${await signBooking(id, party)}`;
}

// "Tue, Dec 2, 10:00 – 10:30 AM CST"
export function formatMeeting(start: string, end: string, timeZone: string) {
  const day = new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", timeZone }).format(new Date(start));
  const time = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone });
  const zone = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "short" }).formatToParts(new Date(start)).find((p) => p.type === "timeZoneName")?.value ?? "";
  return `${day}, ${time.format(new Date(start))} – ${time.format(new Date(end))} ${zone}`.trim();
}

export function formatDay(date: string, timeZone: string) {
  return new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", timeZone }).format(new Date(date));
}

// ── Emails ───────────────────────────────────────────────────────────────

function ics(booking: BookingDetail, method: "REQUEST" | "CANCEL", manageUrl: string) {
  const description = [
    `${booking.title} between ${booking.recruiter.name} (${booking.company.name}) and ${booking.student.name}, booked through LHR Careers.`,
    booking.meetingUrl ? `Join: ${booking.meetingUrl}` : null,
    booking.meetingNote,
    `Cancel or change the time: ${manageUrl}`,
  ]
    .filter(Boolean)
    .join("\n\n");
  return {
    filename: method === "CANCEL" ? "cancel.ics" : "invite.ics",
    contentType: `text/calendar; charset=utf-8; method=${method}`,
    content: buildIcs({
      method,
      uid: booking.uid,
      sequence: booking.sequence,
      start: new Date(booking.startsAt!),
      end: new Date(booking.endsAt!),
      summary: `${booking.title}: ${booking.company.name} and ${booking.student.name}`,
      description,
      location: booking.meetingUrl ?? booking.meetingNote,
      url: booking.meetingUrl,
      organizer: { name: "LHR Careers", email: BOOKINGS_ADDRESS },
      attendees: [
        { name: booking.recruiter.name, email: booking.recruiter.email },
        { name: booking.student.name, email: booking.student.email },
      ],
    }),
  };
}

export async function emailBookingInvite(booking: BookingDetail) {
  await sendEmail(
    booking.student.email,
    "booking_invite",
    bookingInviteEmail({
      company: booking.company.name,
      recruiter: booking.recruiter.name,
      title: booking.title,
      message: booking.message,
      minutes: booking.minutes,
      pickUrl: await bookingUrl(booking.id, "student"),
      expires: formatDay(booking.expiresAt, STUDENT_TIMEZONE),
    }),
    { fromBookings: true },
  );
}

// Both sides, each with their own manage link and their own timezone.
export async function emailBookingConfirmed(booking: BookingDetail, rescheduled: boolean) {
  if (!booking.startsAt || !booking.endsAt) return;
  for (const party of ["student", "partner"] as const) {
    const forStudent = party === "student";
    const manageUrl = await bookingUrl(booking.id, party);
    await sendEmail(
      forStudent ? booking.student.email : booking.recruiter.email,
      rescheduled ? "booking_updated" : "booking_confirmed",
      bookingConfirmedEmail({
        title: booking.title,
        company: booking.company.name,
        withName: forStudent ? booking.recruiter.name : booking.student.name,
        when: formatMeeting(booking.startsAt, booking.endsAt, forStudent ? STUDENT_TIMEZONE : booking.recruiter.timezone),
        meetingUrl: booking.meetingUrl,
        meetingNote: booking.meetingNote,
        manageUrl,
        manageLabel: forStudent ? "Change the time or cancel" : "Cancel the meeting",
        forStudent,
        rescheduled,
      }),
      { fromBookings: true, attachments: [ics(booking, "REQUEST", manageUrl)] },
    );
  }
}

export async function emailBookingCancelled(booking: BookingDetail, by: BookingParty) {
  if (!booking.startsAt || !booking.endsAt) return;
  for (const party of ["student", "partner"] as const) {
    const forStudent = party === "student";
    const manageUrl = await bookingUrl(booking.id, party);
    await sendEmail(
      forStudent ? booking.student.email : booking.recruiter.email,
      "booking_cancelled",
      bookingCancelledEmail({
        title: booking.title,
        company: booking.company.name,
        withName: forStudent ? booking.recruiter.name : booking.student.name,
        when: formatMeeting(booking.startsAt, booking.endsAt, forStudent ? STUDENT_TIMEZONE : booking.recruiter.timezone),
        meetingUrl: booking.meetingUrl,
        meetingNote: booking.meetingNote,
        manageUrl,
        manageLabel: "",
        forStudent,
        cancelledBy: by === party ? "you" : "them",
        reason: booking.cancelReason,
      }),
      { fromBookings: true, attachments: [ics(booking, "CANCEL", manageUrl)] },
    );
  }
}

// ── Who can book open times ──────────────────────────────────────────────
// A member books open times only once recruiters can see their profile: the same is_listable rule
// the Student directory uses (complete and not hidden). Null when they can book; otherwise why not.
// Personal invitations aren't gated: the recruiter has already chosen that student.
export type BookingBlock = { hidden: boolean; missing: string[] };

export async function openTimeBlock(viewerId: string, team: string | null): Promise<BookingBlock | null> {
  const supabase = await createClient();
  const { data: listable, error } = await supabase.rpc("is_listable", { p_student: viewerId });
  if (error) throw error;
  if (listable === true) return null;
  const profile = await loadStudentProfile(viewerId, team ?? "");
  const { missingForPartners } = readiness(profile.student, profile.skillIds.length, profile.files);
  return { hidden: profile.student ? !profile.student.visible : false, missing: missingForPartners };
}

export function openTimeBlockMessage(block: BookingBlock) {
  if (block.missing.length > 0) return `Finish your profile before booking a time. Add ${joinList(block.missing)}.`;
  if (block.hidden) return "Your profile is hidden from Partners. Show it again before booking a time.";
  return "Finish your profile before booking a time.";
}
