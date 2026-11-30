import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { SubmitButton } from "@/components/submit-button";
import { requireActivePartner } from "@/lib/auth";
import { companyFor } from "@/lib/partner";
import { createClient } from "@/lib/supabase/server";
import { cancelPortfolioInvite } from "./actions";
import { PortfolioInviteForm } from "./invite-form";

export const metadata: Metadata = { title: "Portfolio companies" };

const dateFormat = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/Chicago" });

type Row = { company_id: string; name: string; active: boolean; created_at: string; invite_email: string | null; joined: boolean };

// A VC firm's recruiters bring in their portfolio companies, up to the places Longhorn Racing gave
// the firm. Each company gets its own access; the firm doesn't see inside it.
export default async function PortfolioPage() {
  const viewer = await requireActivePartner();
  const firm = await companyFor(viewer.id);
  if (!firm || firm.kind !== "vc") redirect("/partner/students");

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_portfolio");
  const rows = (data ?? []) as Row[];
  const left = Math.max(0, firm.portfolioLimit - rows.length);

  return (
    <div className="admin-stack">
      <header className="page-head">
        <h1>Portfolio companies</h1>
        <p>
          Invite your portfolio companies to LHR Careers. Each gets its own access to the Student directory and job board, under its own name. You don&apos;t
          see their activity and they don&apos;t see yours.
        </p>
      </header>

      <section className="panel profile-section" aria-labelledby="portfolio-invite-title">
        <div className="section-head">
          <h2 id="portfolio-invite-title">Invite a company</h2>
          <p className="field-hint num">
            {rows.length} of {firm.portfolioLimit} places used
          </p>
        </div>
        {left > 0 ? (
          <>
            <p className="field-hint">We email their recruiter a sign-in link. Their first sign-in with that address gives them access.</p>
            <PortfolioInviteForm />
          </>
        ) : (
          <p className="field-hint">
            You&apos;ve used every place. Cancel an invitation nobody has accepted yet, or ask your Longhorn Racing contact for more places.
          </p>
        )}
      </section>

      <section className="panel table-panel" aria-labelledby="portfolio-list-title">
        <div className="table-head">
          <h2 id="portfolio-list-title">Your portfolio</h2>
        </div>
        {error ? (
          <p className="table-message">We couldn&apos;t load your portfolio. Refresh the page to try again.</p>
        ) : rows.length === 0 ? (
          <p className="table-message">No portfolio companies yet.</p>
        ) : (
          <ul className="invite-list portfolio-list">
            {rows.map((row) => (
              <li key={row.company_id}>
                <span>
                  <span className="cell-primary">{row.name}</span>
                  <span className="cell-secondary">
                    {row.joined
                      ? `Joined, invited ${dateFormat.format(new Date(row.created_at))}${row.active ? "" : ". Access paused by Longhorn Racing"}`
                      : `Invited ${row.invite_email ?? ""} on ${dateFormat.format(new Date(row.created_at))}, hasn't signed in yet`}
                  </span>
                </span>
                {!row.joined && (
                  <form action={cancelPortfolioInvite}>
                    <input type="hidden" name="companyId" value={row.company_id} />
                    <SubmitButton variant="secondary" pendingLabel="Cancelling">
                      Cancel invite
                    </SubmitButton>
                  </form>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
