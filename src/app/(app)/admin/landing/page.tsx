import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { deleteTestimonial, setTestimonialVisible } from "./actions";
import { TestimonialForm } from "./testimonial-form";

export const metadata: Metadata = { title: "Landing page" };

export default async function LandingAdminPage() {
  const viewer = await requireStaff();
  if (!viewer.isAdmin) redirect("/admin");

  const supabase = await createClient();
  const { data } = await supabase
    .from("landing_testimonials")
    .select("id, quote, name, role, company, visible")
    .order("sort");
  const quotes = data ?? [];
  const shown = quotes.filter((q) => q.visible).length;

  return (
    <div className="admin-stack">
      <header className="page-head">
        <h1>Landing page</h1>
        <p>
          Quotes from Partner recruiters for the public landing page. The testimonials section appears only while at least one quote is shown
          {shown ? `; ${shown} ${shown === 1 ? "is" : "are"} shown now.` : ", so it's hidden now."}
        </p>
      </header>

      <section className="panel profile-section" aria-labelledby="add-quote-title">
        <h2 id="add-quote-title">Add a quote</h2>
        <TestimonialForm />
      </section>

      {quotes.length > 0 && (
        <section className="panel profile-section" aria-labelledby="quotes-title">
          <h2 id="quotes-title">Quotes</h2>
          <ul className="list-items">
            {quotes.map((q) => (
              <li key={q.id} data-hidden={q.visible ? undefined : ""}>
                <span>
                  &ldquo;{q.quote}&rdquo; {q.name}
                  {[q.role, q.company].filter(Boolean).length > 0 && `, ${[q.role, q.company].filter(Boolean).join(", ")}`}
                  {!q.visible && <span className="list-hidden"> · Hidden</span>}
                </span>
                <span className="row-actions">
                  <form action={setTestimonialVisible}>
                    <input type="hidden" name="id" value={q.id} />
                    <input type="hidden" name="visible" value={q.visible ? "false" : "true"} />
                    <button type="submit" className="btn btn-quiet list-toggle">
                      {q.visible ? "Hide" : "Show"}
                    </button>
                  </form>
                  <form action={deleteTestimonial}>
                    <input type="hidden" name="id" value={q.id} />
                    <button type="submit" className="btn btn-quiet list-toggle" aria-label={`Delete the quote from ${q.name}`}>
                      Delete
                    </button>
                  </form>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
