import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { SubmitButton } from "@/components/submit-button";
import { requireActivePartner } from "@/lib/auth";
import { graduationLabel, type GradSemester } from "@/lib/student-options";
import { createClient } from "@/lib/supabase/server";
import { teamName } from "@/lib/teams";
import { deleteShortlist, removeFromShortlist, revokeShare } from "../actions";
import { NoteForm, RenameForm, ShareForm } from "../shortlist-forms";

type Props = { params: Promise<{ id: string }> };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const dateFormat = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "America/Chicago" });

type Entry = { student_id: string; note: string | null; added_at: string };
type Book = { user_id: string; full_name: string | null; email: string; team: string | null; subsystem_name: string | null; major: string | null; grad_year: number | null; grad_semester: GradSemester | null; grad_month: number | null };
type Share = { id: string; email: string; created_at: string; expires_at: string; revoked_at: string | null; last_viewed_at: string | null; view_count: number };

async function loadList(id: string) {
  if (!UUID.test(id)) return null;
  const supabase = await createClient();
  const { data } = await supabase.from("shortlists").select("id, name").eq("id", id).maybeSingle();
  return data as { id: string; name: string } | null;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const list = await loadList((await params).id);
  return { title: list?.name ?? "Shortlist" };
}

export default async function ShortlistPage({ params }: Props) {
  const viewer = await requireActivePartner();
  const { id } = await params;
  const list = await loadList(id);
  if (!list) notFound();

  const supabase = await createClient();
  const [{ data: entryRows }, { data: shareRows }] = await Promise.all([
    supabase.from("shortlist_entries").select("student_id, note, added_at").eq("shortlist_id", id).order("added_at"),
    supabase.from("shortlist_shares").select("id, email, created_at, expires_at, revoked_at, last_viewed_at, view_count").eq("shortlist_id", id).order("created_at", { ascending: false }),
  ]);
  const entries = (entryRows ?? []) as Entry[];
  // Students the company can no longer see (hidden profile, out of scope) are kept but greyed out.
  const { data: bookRows } = entries.length
    ? await supabase
        .from("resume_book")
        .select("user_id, full_name, email, team, subsystem_name, major, grad_year, grad_semester, grad_month")
        .in(
          "user_id",
          entries.map((e) => e.student_id),
        )
    : { data: [] };
  const book = new Map(((bookRows ?? []) as Book[]).map((row) => [row.user_id, row]));
  const shares = (shareRows ?? []) as Share[];
  const now = new Date();
  const live = (share: Share) => !share.revoked_at && new Date(share.expires_at) > now;
  const domain = viewer.email.split("@")[1] ?? "your company";

  return (
    <div className="admin-stack">
      <Link href="/partner/shortlists" className="link back-link">
        All shortlists
      </Link>
      <header className="page-head">
        <h1>{list.name}</h1>
        <p>
          {entries.length} {entries.length === 1 ? "student" : "students"}. Everyone at your company with LHR Careers access sees and edits this list.
        </p>
      </header>

      <div className="detail-grid">
        <div className="detail-main">
          <section className="panel table-panel" aria-labelledby="entries-title">
            <div className="table-head">
              <h2 id="entries-title">Students</h2>
            </div>
            {entries.length === 0 ? (
              <p className="table-message">
                Nobody on this list yet. Open a student in the{" "}
                <Link href="/partner/students" className="link">
                  Student directory
                </Link>{" "}
                and add them from their page.
              </p>
            ) : (
              <ul className="entry-list">
                {entries.map((entry) => {
                  const row = book.get(entry.student_id);
                  const name = row?.full_name?.trim() || row?.email || "Student no longer available";
                  return (
                    <li key={entry.student_id} className={row ? undefined : "is-gone"}>
                      <div className="entry-head">
                        <span>
                          {row ? (
                            <Link href={`/partner/students/${entry.student_id}`} className="cell-primary link-plain">
                              {name}
                            </Link>
                          ) : (
                            <span className="cell-primary">{name}</span>
                          )}
                          <span className="cell-secondary">
                            {row
                              ? [teamName(row.team), row.subsystem_name, row.major, graduationLabel(row.grad_year, row.grad_month, row.grad_semester) ? `graduates ${graduationLabel(row.grad_year, row.grad_month, row.grad_semester)}` : null]
                                  .filter(Boolean)
                                  .join(", ")
                              : "They hid their profile or left the directory, so shared links leave them out."}
                          </span>
                        </span>
                        <form action={removeFromShortlist}>
                          <input type="hidden" name="listId" value={id} />
                          <input type="hidden" name="studentId" value={entry.student_id} />
                          <SubmitButton variant="secondary" pendingLabel="Removing">
                            Remove<span className="sr-only"> {name}</span>
                          </SubmitButton>
                        </form>
                      </div>
                      {row && <NoteForm listId={id} studentId={entry.student_id} note={entry.note} name={name} />}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>

        <div className="detail-side">
          <section className="panel profile-section" aria-labelledby="share-title">
            <h2 id="share-title">Share with a colleague</h2>
            <p className="field-hint">They get a private link for 30 days showing these students, your notes, resumes and work. Every resume they open is logged.</p>
            <ShareForm listId={id} domain={domain} />
            {shares.length > 0 && (
              <ul className="invite-list">
                {shares.map((share) => (
                  <li key={share.id}>
                    <span>
                      <span className="cell-primary">{share.email}</span>
                      <span className="cell-secondary">
                        {share.revoked_at
                          ? "Link turned off"
                          : !live(share)
                            ? "Link expired"
                            : share.last_viewed_at
                              ? `Opened ${share.view_count} ${share.view_count === 1 ? "time" : "times"}, last ${dateFormat.format(new Date(share.last_viewed_at))}`
                              : `Sent ${dateFormat.format(new Date(share.created_at))}, not opened yet`}
                      </span>
                    </span>
                    {live(share) && (
                      <form action={revokeShare}>
                        <input type="hidden" name="listId" value={id} />
                        <input type="hidden" name="shareId" value={share.id} />
                        <SubmitButton variant="secondary" pendingLabel="Turning off">
                          Turn off<span className="sr-only"> the link for {share.email}</span>
                        </SubmitButton>
                      </form>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="panel profile-section" aria-labelledby="list-settings-title">
            <h2 id="list-settings-title">List</h2>
            <RenameForm listId={id} name={list.name} />
            <form action={deleteShortlist} className="danger-row">
              <input type="hidden" name="listId" value={id} />
              <p className="field-hint">Deleting the list also turns off every link to it.</p>
              <SubmitButton variant="danger" pendingLabel="Deleting">
                Delete list
              </SubmitButton>
            </form>
          </section>
        </div>
      </div>
    </div>
  );
}
