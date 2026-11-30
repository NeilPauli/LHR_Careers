import type { Metadata } from "next";
import Link from "next/link";
import { SubmitButton } from "@/components/submit-button";
import { requireActivePartner } from "@/lib/auth";
import { formatDay, formatMeeting } from "@/lib/bookings";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { DateTile, timeRange } from "@/components/date-tile";
import { cancelAsPartner, removeTimeOff } from "./actions";
import { HoursForm, SettingsForm, TimeOffForm, type CalendarSettings, type HoursRow } from "./calendar-forms";

export const metadata: Metadata = { title: "Calendar" };

type BookingRow = {
  id: string;
  status: "invited" | "confirmed" | "cancelled";
  title: string;
  starts_at: string | null;
  ends_at: string | null;
  expires_at: string;
  student_id: string;
};

const ZONES = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : ["America/Chicago"];

const DEFAULTS: CalendarSettings = {
  timezone: "America/Chicago",
  slotMinutes: 30,
  bufferMinutes: 10,
  minNoticeHours: 12,
  bookingWindowDays: 21,
  meetingUrl: null,
  meetingNote: null,
  meetingTitle: "Coffee chat",
  openToStudents: true,
};

// A recruiter's hours, set once: students they invite pick from these. No calendar account is
// connected; meetings arrive as calendar invites by email.
export default async function CalendarPage() {
  const viewer = await requireActivePartner();
  const supabase = await createClient();
  const now = new Date().toISOString();
  const [settings, hours, timeOff, bookings] = await Promise.all([
    supabase.from("partner_calendar_settings").select("timezone, slot_minutes, buffer_minutes, min_notice_hours, booking_window_days, meeting_url, meeting_note, meeting_title, open_to_students").eq("user_id", viewer.id).maybeSingle(),
    supabase.from("partner_availability").select("weekday, starts, ends").eq("user_id", viewer.id).order("weekday").order("starts"),
    supabase.from("partner_time_off").select("id, starts_at, ends_at, note").eq("user_id", viewer.id).gt("ends_at", now).order("starts_at"),
    supabase
      .from("bookings")
      .select("id, status, title, starts_at, ends_at, expires_at, student_id")
      .eq("recruiter_id", viewer.id)
      .or(`status.eq.invited,and(status.eq.confirmed,ends_at.gt.${now})`)
      .order("starts_at", { ascending: true, nullsFirst: false }),
  ]);

  const s = settings.data;
  const current: CalendarSettings = s
    ? {
        timezone: s.timezone,
        slotMinutes: s.slot_minutes,
        bufferMinutes: s.buffer_minutes,
        minNoticeHours: s.min_notice_hours,
        bookingWindowDays: s.booking_window_days,
        meetingUrl: s.meeting_url,
        meetingNote: s.meeting_note,
        meetingTitle: s.meeting_title,
        openToStudents: s.open_to_students,
      }
    : DEFAULTS;
  const rows: HoursRow[] = (hours.data ?? []).map((row) => ({ weekday: row.weekday, starts: row.starts.slice(0, 5), ends: row.ends.slice(0, 5) }));
  const ready = Boolean(s) && rows.length > 0;
  const list = (bookings.data ?? []) as unknown as BookingRow[];
  const meetings = list.filter((b) => b.status === "confirmed");
  const waiting = list.filter((b) => b.status === "invited" && new Date(b.expires_at) > new Date());
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: current.timezone }).format(new Date());
  // Recruiters can't read profiles directly; these are their own bookings (row-level security
  // returned them), so the names are looked up with the secret key.
  const ids = [...new Set(list.map((b) => b.student_id))];
  const { data: people } = ids.length ? await createAdminClient().from("profiles").select("id, full_name, email").in("id", ids) : { data: [] };
  const names = new Map((people ?? []).map((p) => [p.id as string, (p.full_name as string | null)?.trim() || (p.email as string)]));
  const name = (b: BookingRow) => names.get(b.student_id) ?? "Student";

  return (
    <div className="admin-stack">
      <header className="page-head">
        <h1>Calendar</h1>
        <p>
          Post the hours you&apos;re free for coffee chats or office hours. LHR members book an open time from their Meetings page, or you can invite
          someone from their profile. You both get a calendar invite by email. Nothing connects to your calendar, so add time off here when you&apos;re away.
        </p>
      </header>

      {!ready && (
        <div className="notice notice-pending" role="status">
          <p>Save your settings and at least one window of hours, and students can start booking.</p>
        </div>
      )}

      <section className="panel table-panel" aria-labelledby="meetings-title">
        <div className="table-head">
          <h2 id="meetings-title">Upcoming meetings</h2>
          <span className="num text-[var(--color-muted)]">{meetings.length}</span>
        </div>
        {meetings.length === 0 ? (
          <p className="table-message">No meetings booked yet. Students book from your open times, or you can invite one from the directory.</p>
        ) : (
          <ul className="invite-list meeting-list">
            {meetings.map((b) => (
              <li key={b.id}>
                <DateTile at={b.starts_at!} timeZone={current.timezone} />
                <span className="meeting-text">
                  <Link href={`/partner/students/${b.student_id}`} className="cell-primary link-plain">
                    {name(b)}
                  </Link>
                  <span className="cell-secondary">{b.title}</span>
                  <span className="meeting-when">
                    <span className="sr-only">{formatMeeting(b.starts_at!, b.ends_at!, current.timezone)}</span>
                    <span aria-hidden="true">{timeRange(b.starts_at!, b.ends_at!, current.timezone)}</span>
                  </span>
                </span>
                <form action={cancelAsPartner}>
                  <input type="hidden" name="id" value={b.id} />
                  <SubmitButton variant="secondary" pendingLabel="Cancelling">
                    Cancel<span className="sr-only"> the meeting with {name(b)}</span>
                  </SubmitButton>
                </form>
              </li>
            ))}
          </ul>
        )}
        {waiting.length > 0 && (
          <div className="invite-panel">
            <h3>Invited, no time picked yet</h3>
            <ul className="invite-list">
              {waiting.map((b) => (
                <li key={b.id}>
                  <span>
                    <Link href={`/partner/students/${b.student_id}`} className="cell-primary link-plain">
                      {name(b)}
                    </Link>
                    <span className="cell-secondary">
                      {b.title}, invited. The link works until {formatDay(b.expires_at, current.timezone)}.
                    </span>
                  </span>
                  <form action={cancelAsPartner}>
                    <input type="hidden" name="id" value={b.id} />
                    <SubmitButton variant="secondary" pendingLabel="Withdrawing">
                      Withdraw<span className="sr-only"> the invitation to {name(b)}</span>
                    </SubmitButton>
                  </form>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      <div className="detail-grid">
        <div className="detail-main">
          <section className="panel profile-section" aria-labelledby="hours-title">
            <h2 id="hours-title">Weekly hours</h2>
            <p className="field-hint">In your timezone. Students see open times inside these windows, minus meetings, the gap around them and time off.</p>
            <HoursForm rows={rows} />
          </section>

          <section className="panel profile-section" aria-labelledby="timeoff-title">
            <h2 id="timeoff-title">Time off</h2>
            <p className="field-hint">Whole days you&apos;re away. Meetings already booked stay; cancel them above if you need to.</p>
            <TimeOffForm today={today} />
            {(timeOff.data ?? []).length > 0 && (
              <ul className="invite-list">
                {(timeOff.data ?? []).map((off) => {
                  const last = new Date(new Date(off.ends_at).getTime() - 1).toISOString();
                  const first = formatDay(off.starts_at, current.timezone);
                  const end = formatDay(last, current.timezone);
                  return (
                    <li key={off.id}>
                      <span>
                        <span className="cell-primary">{first === end ? first : `${first} to ${end}`}</span>
                        {off.note && <span className="cell-secondary">{off.note}</span>}
                      </span>
                      <form action={removeTimeOff}>
                        <input type="hidden" name="id" value={off.id} />
                        <SubmitButton variant="secondary" pendingLabel="Removing">
                          Remove
                        </SubmitButton>
                      </form>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>
        <div className="detail-side">
          <section className="panel profile-section" aria-labelledby="settings-title">
            <h2 id="settings-title">Settings</h2>
            <SettingsForm settings={current} zones={ZONES.includes(current.timezone) ? ZONES : [...ZONES, current.timezone].sort()} />
          </section>
        </div>
      </div>
    </div>
  );
}
