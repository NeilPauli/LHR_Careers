import type { Metadata } from "next";
import Link from "next/link";
import { Lockup } from "@/components/lockup";
import { ThemeSwitch } from "@/components/theme-switch";
import { bookingAccess, bookingSlots, formatMeeting, STUDENT_TIMEZONE } from "@/lib/bookings";
import { groupSlots as group } from "@/lib/slot-days";
import { CancelForm, SlotPicker } from "./book-forms";

export const metadata: Metadata = { title: "Book a time", robots: { index: false, follow: false } };

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const one = (value: string | string[] | undefined) => (typeof value === "string" ? value : "");

// Where a booking email's links land. Works signed out (the link carries a signed token) and for
// the signed-in student or recruiter. The student picks or changes the time; either side cancels.
export default async function BookPage({ params, searchParams }: Props) {
  const [{ id }, search] = await Promise.all([params, searchParams]);
  const as = one(search.as);
  const t = one(search.t);
  const access = await bookingAccess(id, as, t);

  const shell = (children: React.ReactNode) => (
    <div className="standalone">
      <header className="standalone-bar">
        <Link href="/" className="signin-lockup" aria-label="LHR Careers">
          <Lockup height={44} />
        </Link>
        <ThemeSwitch />
      </header>
      <main className="standalone-main book-main">{children}</main>
    </div>
  );

  if (!access) {
    return shell(
      <header className="page-head">
        <h1>This link doesn&apos;t work</h1>
        <p>It may have been copied only in part. Open the latest email about this meeting, or sign in to LHR Careers to see your meetings.</p>
        <p>
          <Link href="/login" className="btn btn-primary">
            Sign in
          </Link>
        </p>
      </header>,
    );
  }

  const { booking, party } = access;
  const hidden = { id, as: as || party, t };
  const forStudent = party === "student";
  const zone = forStudent ? STUDENT_TIMEZONE : booking.recruiter.timezone;
  const other = forStudent ? `${booking.recruiter.name}, ${booking.company.name}` : booking.student.name;
  const when = booking.startsAt && booking.endsAt ? formatMeeting(booking.startsAt, booking.endsAt, zone) : null;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: zone }).format(new Date());
  const zoneName = new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: "long" }).formatToParts(new Date()).find((p) => p.type === "timeZoneName")?.value ?? zone;

  if (booking.status === "cancelled") {
    return shell(
      <header className="page-head">
        <h1>This meeting was cancelled</h1>
        <p>
          {booking.title} with {other}
          {when ? `, ${when}` : ""}, was cancelled{booking.cancelledBy ? ` by ${booking.cancelledBy === party ? "you" : forStudent ? "the recruiter" : "the student"}` : ""}.
          {booking.cancelReason ? ` Reason: ${booking.cancelReason}` : ""}
        </p>
      </header>,
    );
  }

  if (booking.status === "invited") {
    if (!forStudent) {
      return shell(
        <>
          <header className="page-head">
            <h1>Invited {booking.student.name.split(" ")[0]}, no time picked yet</h1>
            <p>You offered a {booking.minutes}-minute {booking.title.toLowerCase()}. You&apos;ll get a calendar invite if they book.</p>
          </header>
          <CancelForm label="Withdraw the invitation" {...hidden} />
        </>,
      );
    }
    if (booking.expired) {
      return shell(
        <header className="page-head">
          <h1>This invitation has expired</h1>
          <p>Reply to {booking.recruiter.name}&apos;s email if you&apos;d still like to talk; they can send a new one.</p>
        </header>,
      );
    }
    const days = group(await bookingSlots(id), zone);
    return shell(
      <>
        <header className="page-head">
          <h1>
            {booking.title} with {booking.company.name}
          </h1>
          <p>
            {booking.recruiter.name} would like to meet for {booking.minutes} minutes{booking.jobTitle ? ` about ${booking.jobTitle}` : ""}. Book a time if
            you&apos;re interested. Times are in {zoneName}.
          </p>
        </header>
        {booking.message && (
          <blockquote className="book-message">
            <p>{booking.message}</p>
            <footer>{booking.recruiter.name}</footer>
          </blockquote>
        )}
        <SlotPicker days={days} current={null} today={today} submitLabel="Book this time" fields={hidden} />
        <p className="field-hint book-foot">No need to reply if none of these suit you; the offer simply expires.</p>
      </>,
    );
  }

  // Confirmed, and already started: nothing left to change.
  if (booking.startsAt && new Date(booking.startsAt) <= new Date()) {
    return shell(
      <header className="page-head">
        <h1>This meeting has passed</h1>
        <p>
          {booking.title} with {other}, {when}.
        </p>
      </header>,
    );
  }

  // Confirmed.
  const days = forStudent ? group(await bookingSlots(id), zone) : [];
  return shell(
    <>
      <header className="page-head">
        <h1>You&apos;re booked</h1>
        <p>
          {booking.title} with {other}. We emailed you both a calendar invite.
        </p>
      </header>
      <dl className="book-summary panel">
        <div>
          <dt>When</dt>
          <dd>{when}</dd>
        </div>
        <div>
          <dt>With</dt>
          <dd>{other}</dd>
        </div>
        {booking.meetingUrl && (
          <div>
            <dt>Meeting link</dt>
            <dd>
              <a href={booking.meetingUrl} className="link" rel="noopener noreferrer" target="_blank">
                {booking.meetingUrl.replace(/^https:\/\//, "")}
              </a>
            </dd>
          </div>
        )}
        {booking.meetingNote && (
          <div>
            <dt>Details</dt>
            <dd>{booking.meetingNote}</dd>
          </div>
        )}
      </dl>
      {forStudent && (
        <section className="book-change" aria-labelledby="change-title">
          <h2 id="change-title">Change the time</h2>
          <p className="field-hint">Your current time is marked. Times are in {zoneName}.</p>
          <SlotPicker days={days} today={today} current={booking.startsAt ? new Date(booking.startsAt).toISOString() : null} submitLabel="Move to this time" fields={hidden} />
        </section>
      )}
      <div className="book-decline">
        <p className="field-hint">Changes in your calendar app don&apos;t reach the other person. Cancel here instead.</p>
        <CancelForm label="Cancel the meeting" {...hidden} />
      </div>
    </>,
  );
}
