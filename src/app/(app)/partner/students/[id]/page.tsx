import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PartnerProfileView } from "@/components/partner-profile-view";
import { requireActivePartner } from "@/lib/auth";
import { companyFor } from "@/lib/partner";
import { filterQuery, loadBookStudent, parseFilters } from "@/lib/resume-book";
import { createClient } from "@/lib/supabase/server";
import { InviteToBookForm } from "../../calendar/calendar-forms";
import { AddToShortlistForm } from "../../shortlists/shortlist-forms";

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const student = await loadBookStudent((await params).id);
  return { title: student?.fullName ?? "Student" };
}

export default async function BookStudentPage({ params, searchParams }: Props) {
  const viewer = await requireActivePartner();
  const [{ id }, search] = await Promise.all([params, searchParams]);
  // Hidden, unfinished or unknown profiles all look the same from here.
  const student = await loadBookStudent(id);
  if (!student) notFound();

  // The list's filters ride along in the URL, so going back lands on the same search.
  const query = filterQuery(parseFilters(search));

  // What this recruiter can do next: invite them to book a time, and put them on a list.
  const supabase = await createClient();
  const [company, settings, hours, openBooking, lists, jobs] = await Promise.all([
    companyFor(viewer.id),
    supabase.from("partner_calendar_settings").select("slot_minutes, meeting_title").eq("user_id", viewer.id).maybeSingle(),
    supabase.from("partner_availability").select("id", { count: "exact", head: true }).eq("user_id", viewer.id),
    supabase
      .from("bookings")
      .select("status, starts_at")
      .eq("recruiter_id", viewer.id)
      .eq("student_id", id)
      .or(`and(status.eq.invited,expires_at.gt.${new Date().toISOString()}),and(status.eq.confirmed,ends_at.gt.${new Date().toISOString()})`)
      .limit(1)
      .maybeSingle(),
    supabase.from("shortlists").select("id, name, shortlist_entries(student_id)").order("updated_at", { ascending: false }),
    supabase.from("jobs").select("id, title, company_id").eq("status", "open").order("created_at", { ascending: false }),
  ]);
  const firstName = student.fullName.split(" ")[0];
  const calendarReady = Boolean(settings.data) && (hours.count ?? 0) > 0;
  const listOptions = ((lists.data ?? []) as unknown as { id: string; name: string; shortlist_entries: { student_id: string }[] }[]).map((list) => ({
    id: list.id,
    name: list.name,
    has: list.shortlist_entries.some((entry) => entry.student_id === id),
  }));
  const meeting = openBooking.data as { status: "invited" | "confirmed"; starts_at: string | null } | null;

  return (
    <div className="pv-page">
      <Link href={`/partner/students${query ? `?${query}` : ""}`} className="link back-link">
        Back to the student directory
      </Link>
      <div className="pv-tools">
        <details className="panel pv-tool">
          <summary>
            <span className="pv-tool-title">Book a time</span>
            <span className="pv-tool-hint">
              {meeting ? (meeting.status === "confirmed" ? "Meeting booked" : "Invited, waiting for a time") : `Invite ${firstName} to a ${settings.data?.meeting_title?.toLowerCase() ?? "coffee chat"}`}
            </span>
          </summary>
          <div className="pv-tool-body">
          {meeting ? (
            <p className="field-hint">
              {meeting.status === "confirmed" && meeting.starts_at
                ? `You're meeting ${firstName} on ${new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Chicago", timeZoneName: "short" }).format(new Date(meeting.starts_at))}. `
                : `You've invited ${firstName}; they haven't picked a time yet. `}
              <Link href="/partner/calendar" className="link">
                See your calendar
              </Link>
            </p>
          ) : calendarReady ? (
            <InviteToBookForm studentId={id} firstName={firstName} company={company?.name ?? "your company"} jobs={((jobs.data ?? []) as { id: string; title: string; company_id: string }[]).filter((job) => job.company_id === company?.id)} minutes={settings.data?.slot_minutes ?? 30} defaultTitle={settings.data?.meeting_title ?? "Coffee chat"} />
          ) : (
            <p className="field-hint">
              Post the hours you&apos;re free on your Calendar, then invite {firstName} to pick one.{" "}
              <Link href="/partner/calendar" className="link">
                Set your hours
              </Link>
            </p>
          )}
          </div>
        </details>
        <details className="panel pv-tool">
          <summary>
            <span className="pv-tool-title">Add to a shortlist</span>
            <span className="pv-tool-hint">
              {listOptions.some((list) => list.has)
                ? `On ${listOptions
                    .filter((list) => list.has)
                    .map((list) => list.name)
                    .join(", ")}`
                : "Collect students and share them with your hiring managers"}
            </span>
          </summary>
          <div className="pv-tool-body">
            <AddToShortlistForm studentId={id} firstName={firstName} lists={listOptions} />
          </div>
        </details>
      </div>
      <PartnerProfileView profile={student} />
    </div>
  );
}
