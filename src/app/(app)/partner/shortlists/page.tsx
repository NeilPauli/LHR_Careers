import type { Metadata } from "next";
import Link from "next/link";
import { requireActivePartner } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { NewShortlistForm } from "./shortlist-forms";

export const metadata: Metadata = { title: "Shortlists" };

const dateFormat = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "America/Chicago" });

type ListRow = {
  id: string;
  name: string;
  updated_at: string;
  creator: { full_name: string | null; email: string } | null;
  shortlist_entries: { count: number }[];
};

// Lists the company's recruiters build together and send to hiring managers.
export default async function ShortlistsPage() {
  await requireActivePartner();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("shortlists")
    .select("id, name, updated_at, creator:created_by(full_name, email), shortlist_entries(count)")
    .order("updated_at", { ascending: false });
  const lists = (data ?? []) as unknown as ListRow[];

  return (
    <div className="admin-stack">
      <header className="page-head">
        <h1>Shortlists</h1>
        <p>
          Collect students into lists your whole team shares, with a note on each. Send a list to a hiring manager at your company as a private link; they
          don&apos;t need an account.
        </p>
      </header>

      <section className="panel profile-section" aria-label="Create a list">
        <NewShortlistForm />
      </section>

      <section className="panel table-panel" aria-labelledby="lists-title">
        <div className="table-head">
          <h2 id="lists-title">Your lists</h2>
          <span className="num text-[var(--color-muted)]">{lists.length}</span>
        </div>
        {error ? (
          <p className="table-message">We couldn&apos;t load your lists. Refresh the page to try again.</p>
        ) : lists.length === 0 ? (
          <p className="table-message">
            No lists yet. Create one here, or add a student from their page in the{" "}
            <Link href="/partner/students" className="link">
              Student directory
            </Link>
            .
          </p>
        ) : (
          <table className="data-table">
            <thead>
              <tr>
                <th scope="col">List</th>
                <th scope="col" className="num">
                  Students
                </th>
                <th scope="col" className="num">
                  Updated
                </th>
              </tr>
            </thead>
            <tbody>
              {lists.map((list) => (
                <tr key={list.id}>
                  <td>
                    <Link href={`/partner/shortlists/${list.id}`} className="cell-primary link-plain">
                      {list.name}
                    </Link>
                    {list.creator && <span className="cell-secondary">Started by {list.creator.full_name?.trim() || list.creator.email}</span>}
                  </td>
                  <td className="num">{list.shortlist_entries[0]?.count ?? 0}</td>
                  <td className="num">{dateFormat.format(new Date(list.updated_at))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
