import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { DateTile, timeRange } from "@/components/date-tile";
import { requireViewer } from "@/lib/auth";
import { formatDay, formatMeeting, openRecruiters, STUDENT_TIMEZONE } from "@/lib/bookings";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Meetings" };

type Row = {
  id: string;
  status: "invited" | "confirmed" | "cancelled";
  title: string;
  recruiter_id: string;
  starts_at: string | null;
  ends_at: string | null;
  expires_at: string;
  partner_companies: { name: string } | null;
};

const NEXT = new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: STUDENT_TIMEZONE });

// A member's meetings with Partner recruiters: what's booked, personal invitations, and every
// recruiter with open times they can book.
export default async function MeetingsPage() {
  const viewer = await requireViewer();
  if (viewer.accountType !== "member" || viewer.status !== "active") redirect("/");
  const supabase = await createClient();
  const now = new Date().toISOString();
  const [{ data, error }, recruiters] = await Promise.all([
    supabase
      .from("bookings")
      .select("id, status, title, recruiter_id, starts_at, ends_at, expires_at, partner_companies(name)")
      .eq("student_id", viewer.id)
      .or(`and(status.eq.invited,expires_at.gt.${now}),and(status.eq.confirmed,ends_at.gt.${now})`)
      .order("starts_at", { ascending: true, nullsFirst: true }),
    openRecruiters(viewer.id),
  ]);
  const rows = (data ?? []) as unknown as Row[];
  const invites = rows.filter((row) => row.status === "invited");
  const meetings = rows.filter((row) => row.status === "confirmed");
  const booked = new Map(meetings.map((m) => [m.recruiter_id, m.id]));
  const invitedBy = new Set(invites.map((i) => i.recruiter_id));
  const open = recruiters.filter((r) => !invitedBy.has(r.id));

  return (
    <div className="admin-stack">
      <header className="page-head">
        <h1>Meetings</h1>
        <p>Partner recruiters post times for coffee chats and office hours. Book any open time and you both get a calendar invite.</p>
      </header>

      {error && <p className="notice notice-error">We couldn&apos;t load your meetings. Refresh the page to try again.</p>}

      {meetings.length > 0 && (
        <section className="panel table-panel" aria-labelledby="upcoming-title">
          <div className="table-head">
            <h2 id="upcoming-title">Booked</h2>
          </div>
          <ul className="invite-list meeting-list">
            {meetings.map((row) => (
              <li key={row.id}>
                <DateTile at={row.starts_at!} timeZone={STUDENT_TIMEZONE} />
                <span className="meeting-text">
                  <span className="cell-primary">{row.partner_companies?.name ?? "A Partner"}</span>
                  <span className="cell-secondary">{row.title}</span>
                  <span className="meeting-when">
                    <span className="sr-only">{formatMeeting(row.starts_at!, row.ends_at!, STUDENT_TIMEZONE)}</span>
                    <span aria-hidden="true">{timeRange(row.starts_at!, row.ends_at!, STUDENT_TIMEZONE)}</span>
                  </span>
                </span>
                <Link href={`/book/${row.id}`} className="btn btn-secondary">
                  Details<span className="sr-only"> for {row.partner_companies?.name}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {invites.length > 0 && (
        <section className="panel table-panel" aria-labelledby="invites-title">
          <div className="table-head">
            <h2 id="invites-title">Invited you</h2>
          </div>
          <ul className="invite-list meeting-list">
            {invites.map((row) => (
              <li key={row.id}>
                <span className="meeting-text">
                  <span className="cell-primary">{row.partner_companies?.name ?? "A Partner"}</span>
                  <span className="cell-secondary">
                    {row.title}. The offer is open until {formatDay(row.expires_at, STUDENT_TIMEZONE)}.
                  </span>
                </span>
                <Link href={`/book/${row.id}`} className="btn btn-primary">
                  See times<span className="sr-only"> for {row.partner_companies?.name}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="open-title" className="open-times">
        <h2 id="open-title">Book a time with a recruiter</h2>
        {open.length === 0 ? (
          <p className="notice notice-pending">
            No recruiters have open times right now. Check back soon; Partners find you through your profile in the meantime.{" "}
            <Link href="/profile" className="link">
              Open your profile
            </Link>
          </p>
        ) : (
          <ul className="open-list">
            {open.map((r) => {
              const mine = booked.get(r.id);
              return (
                <li key={r.id} className="panel open-card">
                  <div className="open-card-head">
                    <h3>{r.company}</h3>
                    <p className="cell-secondary">{r.name}</p>
                  </div>
                  <p className="open-card-what">
                    {r.title}, {r.minutes} minutes
                  </p>
                  <p className="field-hint">
                    {mine ? "You have a time booked." : r.nextSlot ? `Next open: ${NEXT.format(new Date(r.nextSlot))}` : "Fully booked for now."}
                  </p>
                  {mine ? (
                    <Link href={`/book/${mine}`} className="btn btn-secondary">
                      See your time<span className="sr-only"> with {r.company}</span>
                    </Link>
                  ) : r.openCount > 0 ? (
                    <Link href={`/meetings/${r.id}`} className="btn btn-primary">
                      See times<span className="sr-only"> with {r.name}, {r.company}</span>
                    </Link>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
