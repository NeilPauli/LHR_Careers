import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { SlotPicker } from "@/app/book/[id]/book-forms";
import { requireViewer } from "@/lib/auth";
import { openRecruiters, openTimeBlock, recruiterSlots, STUDENT_TIMEZONE } from "@/lib/bookings";
import { joinList } from "@/lib/student-options";
import { groupSlots, todayIn, zoneLongName } from "@/lib/slot-days";
import { createClient } from "@/lib/supabase/server";
import { bookOpenTime } from "../actions";

export const metadata: Metadata = { title: "Book a time" };

type Props = { params: Promise<{ recruiter: string }> };

// One recruiter's open times, as a calendar the member books from directly.
export default async function RecruiterTimesPage({ params }: Props) {
  const { recruiter: id } = await params;
  const viewer = await requireViewer();
  if (viewer.accountType !== "member" || viewer.status !== "active") redirect("/");

  const recruiter = (await openRecruiters(viewer.id)).find((r) => r.id === id);
  if (!recruiter) notFound();

  const supabase = await createClient();
  const { data: existing } = await supabase
    .from("bookings")
    .select("id")
    .eq("student_id", viewer.id)
    .eq("recruiter_id", id)
    .eq("status", "confirmed")
    .gt("ends_at", new Date().toISOString())
    .maybeSingle();

  const block = existing ? null : await openTimeBlock(viewer.id, viewer.team);
  const zone = STUDENT_TIMEZONE;
  const days = existing || block ? [] : groupSlots(await recruiterSlots(id, viewer.id, recruiter.minutes), zone);

  return (
    <div className="admin-stack narrow-wide">
      <p>
        <Link href="/meetings" className="link">
          All recruiters
        </Link>
      </p>
      <header className="page-head">
        <h1>
          {recruiter.title} with {recruiter.company}
        </h1>
        <p>
          {recruiter.name} has {recruiter.minutes} minutes open for LHR members. Pick a time that suits you, and you both get a calendar invite. Times are in{" "}
          {zoneLongName(zone)}.
        </p>
      </header>
      {recruiter.note && (
        <blockquote className="book-message">
          <p>{recruiter.note}</p>
          <footer>{recruiter.name}</footer>
        </blockquote>
      )}
      {existing ? (
        <div className="notice notice-pending" role="status">
          <p>
            You already have a time booked with {recruiter.name}.{" "}
            <Link href={`/book/${existing.id}`} className="link">
              Open it to change or cancel
            </Link>
          </p>
        </div>
      ) : block ? (
        <div className="notice notice-pending" role="status">
          <p>
            {block.missing.length > 0 ? (
              <>Recruiters need to see your profile before you book. Add {joinList(block.missing)} to book a time.</>
            ) : (
              <>Your profile is hidden from Partners. Show it again to book a time.</>
            )}{" "}
            <Link href="/profile" className="link">
              {block.missing.length > 0 ? "Finish your profile" : "Open your profile"}
            </Link>
          </p>
        </div>
      ) : (
        <SlotPicker days={days} current={null} today={todayIn(zone)} submitLabel="Book this time" fields={{ recruiter: id }} action={bookOpenTime} />
      )}
    </div>
  );
}
