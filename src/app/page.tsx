import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Avatar } from "@/components/avatar";
import { LandingModel } from "@/components/landing-model";
import { LandingRacer } from "@/components/landing-racer";
import { Lockup } from "@/components/lockup";
import { ThemeSwitch } from "@/components/theme-switch";
import { getViewer, homeFor } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { TEAMS, type TeamSlug } from "@/lib/teams";
import "./landing.css";

export const metadata: Metadata = {
  title: { absolute: "LHR Careers: hire the engineers behind Longhorn Racing" },
  description:
    "Longhorn Racing's Partners get a private directory of the UT Austin students who design, build and race our Solar, Electric and Combustion cars.",
};

// The page sells the Student directory to companies. Its proof is the directory itself: a
// fictional sample profile, built the way real ones are, with a real 3D model a recruiter can turn.

const HERO_PHOTOS: Record<TeamSlug, { src: string; position: string }> = {
  solar: { src: "/photos/solar-track-blur.jpg", position: "50% 55%" },
  electric: { src: "/photos/electric-car-track.jpg", position: "50% 60%" },
  combustion: { src: "/photos/combustion-push.jpg", position: "50% 45%" },
};

// What a Partner can filter and read. `soon` marks what's on the way rather than built.
const DIRECTORY_FEATURES: { title: string; items: { label: string; soon?: boolean }[] }[] = [
  {
    title: "Filter by",
    items: [{ label: "Team and subsystem" }, { label: "Major" }, { label: "Graduation date" }, { label: "Skills" }, { label: "Work authorization" }, { label: "Experience level", soon: true }],
  },
  {
    title: "See their work",
    items: [{ label: "Resume" }, { label: "Portfolio and video" }, { label: "Interactive CAD models" }, { label: "Engineering drawings" }],
  },
  {
    title: "Availability",
    items: [{ label: "Internship or full-time" }, { label: "Start date", soon: true }, { label: "Available through", soon: true }],
  },
];

// The booking example: a recruiter's week from 10 AM to noon. Minutes count from 10:00; open
// times run every 30 minutes (a 20-minute call and a 10-minute gap).
type CalBlock = { at: number; len: number; kind: "open" | "busy" | "booked"; who?: string };
const CAL_START_HOUR = 10;
const CAL_HOURS = 2;
const CAL_DAYS: { day: string; date: number; blocks: CalBlock[] }[] = [
  { day: "Tue", date: 9, blocks: [{ at: 0, len: 20, kind: "open" }, { at: 30, len: 20, kind: "open" }, { at: 60, len: 50, kind: "busy" }] },
  {
    day: "Wed",
    date: 10,
    blocks: [{ at: 0, len: 40, kind: "busy" }, { at: 60, len: 20, kind: "booked", who: "Jordan Reyes" }, { at: 90, len: 20, kind: "open" }],
  },
  { day: "Thu", date: 11, blocks: [{ at: 0, len: 20, kind: "open" }, { at: 30, len: 80, kind: "busy" }] },
];

function clock(minutes: number) {
  const total = CAL_START_HOUR * 60 + minutes;
  const h = Math.floor(total / 60);
  return `${((h + 11) % 12) + 1}:${String(total % 60).padStart(2, "0")}`;
}

type Testimonial ={ id: string; quote: string; name: string; role: string | null; company: string | null };

export default async function Home() {
  const viewer = await getViewer();
  if (viewer) redirect(homeFor(viewer));

  const supabase = await createClient();
  const { data } = await supabase.from("landing_testimonials").select("id, quote, name, role, company").eq("visible", true).order("sort").limit(3);
  const testimonials = (data as Testimonial[] | null) ?? [];

  return (
    <div className="landing">
      <header className="l-bar">
        <Link href="/" className="l-brand" aria-label="LHR Careers home">
          <Lockup height={34} />
        </Link>
        <nav className="l-nav" aria-label="Main">
          <a href="#sample" className="l-nav-section">
            Sample profile
          </a>
          <a href="#features" className="l-nav-section">
            Features
          </a>
          {testimonials.length > 0 && (
            <a href="#testimonials" className="l-nav-section">
              Testimonials
            </a>
          )}
          <Link href="/login?door=partner">Partner sign in</Link>
          <ThemeSwitch />
        </nav>
      </header>

      <main>
        <section className="l-hero" aria-labelledby="hero-title">
          <div className="l-hero-text">
            <h1 id="hero-title">Hire UT Austin engineers who build real race cars</h1>
            <p className="l-lede">
              Browse resumes, subsystem work, and interactive 3D CAD from Longhorn Racing teams & contact students directly.
            </p>
            <div className="l-actions">
              <Link href="/partners/request" className="l-button">
                Request Partner access
              </Link>
              <a href="#sample" className="l-link">
                See a sample profile
              </a>
            </div>
            <p className="l-action-note">
              Partner-only access. Current LHR Partners receive a sign-in link after officer review. Not a Partner yet? Reach out through the same form to review our partnership agreements.
            </p>
          </div>
          <div className="l-stripes">
            {TEAMS.map((t, i) => (
              <figure key={t.slug} className="l-stripe" data-team={t.slug} style={{ "--i": i } as React.CSSProperties}>
                <Image src={HERO_PHOTOS[t.slug].src} alt={`The Longhorn Racing ${t.name} car`} fill priority sizes="(max-width: 48rem) 130vw, 50vw" style={{ objectPosition: HERO_PHOTOS[t.slug].position }} />
                <figcaption className="l-chip">{t.name}</figcaption>
              </figure>
            ))}
          </div>
        </section>

        <section className="l-access" aria-labelledby="access-title">
          <div className="l-access-text">
            <h2 id="access-title">Skip the stack of identical class-project resumes</h2>
            <p>
              Career fairs and Handshake bury builders under hundreds of class-project resumes. LHR Careers filters the pool before you open it. No student
              appears in the directory without a resume and hardware proof: a CAD model, photo, or build video.
            </p>
          </div>
          <dl className="l-record">
            <div>
              <dt>Engineering students on the team</dt>
              <dd>300+</dd>
            </div>
            <div>
              <dt>The year Formula SAE began here</dt>
              <dd>1981</dd>
            </div>
          </dl>
        </section>

        <section className="l-rank" aria-labelledby="rank-title">
          <div className="l-rank-inner">
            <div className="l-rank-head">
              <h2 id="rank-title">Race beyond UT Austin coursework</h2>
              <p>
                Every member studies at The University of Texas at Austin. On Longhorn Racing, they back up that coursework by designing, building, and racing competition vehicles.
              </p>
            </div>
            <dl className="l-rank-data">
              <div>
                <dt>Undergraduate engineering</dt>
                <dd>#11</dd>
              </div>
              <div>
                <dt>Electrical engineering</dt>
                <dd>#9</dd>
              </div>
              <div>
                <dt>Mechanical engineering</dt>
                <dd>#10</dd>
              </div>
            </dl>
            <p className="l-rank-note">National undergraduate rankings, U.S. News &amp; World Report, 2026 to 2027.</p>
          </div>
        </section>

        <section className="l-sample" id="sample" aria-labelledby="sample-title">
          <div className="l-sample-head">
            <h2 id="sample-title">See what a profile holds before you request access</h2>
            <p>Real student profiles stay private behind Partner sign-in. Jordan Reyes is a sample name paired with an actual LHR KiCad board you can rotate in 3D below.</p>
          </div>

          <ul className="l-fit">
            {DIRECTORY_FEATURES.map((group) => (
              <li key={group.title}>
                <h3>{group.title}</h3>
                <ul className="l-tags">
                  {group.items.map((item) => (
                    <li key={item.label} data-soon={item.soon || undefined}>
                      {item.label}
                      {item.soon && <span className="l-soon">, coming soon</span>}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>

          <article className="l-profile" aria-labelledby="sample-name">
            <header className="l-profile-head">
              <Avatar name="Jordan Reyes" url={null} size={64} className="l-avatar l-avatar-lg" />
              <div>
                <p className="l-profile-name" id="sample-name">
                  Jordan Reyes
                </p>
                <p className="l-profile-role">Electrical and Computer Engineering, Electric team, Electronics subsystem</p>
              </div>
              <span className="l-profile-flag">Sample profile · Real hardware</span>
            </header>

            <div className="l-profile-body">
              <div className="l-resume-pane">
                <h3>Resume</h3>
                {/* A picture of the page, not the PDF: visitors see what a profile holds, and opening
                    or downloading resumes stays with approved Partners. */}
                <figure className="l-resume-sheet">
                  <Image
                    src="/landing/sample-resume.jpg"
                    alt="Jordan Reyes's fictional one-page resume: education, technical skills, engineering experience on Longhorn Racing Electric, projects and honors."
                    width={1081}
                    height={1400}
                    sizes="(max-width: 48rem) 100vw, 40vw"
                    loading="lazy"
                    draggable={false}
                  />
                </figure>
                <p className="l-resume-note">Approved Partners open and download resumes from the directory.</p>
              </div>
              <div className="l-model-pane">
                <h3>IMU breakout board</h3>
                <p>The student&apos;s own board, exported from KiCad. Partners turn it in the browser.</p>
                <LandingModel url="/landing/sample-model.mesh.gz" title="IMU breakout board" />
              </div>
            </div>

            <footer className="l-contact">
              <p>Start a conversation with Jordan.</p>
              <a
                className="l-contact-action"
                href="mailto:?subject=Electrical%20engineering%20internship%2C%20Longhorn%20Racing&body=Hi%20Jordan%2C%0A%0A"
              >
                Email Jordan
              </a>
              <p className="l-contact-note">A sample email draft, with no recipient.</p>
            </footer>
          </article>
        </section>

        <section className="l-features" id="features" aria-labelledby="features-title">
          <h2 id="features-title">Go from first look to scheduled interview in one place</h2>

          <div className="l-feature l-feature-wide">
            <div className="l-feature-text">
              <h3>Post your own openings</h3>
              <p>
                List an internship, co-op or full-time role. Students apply on your company&apos;s careers page, and you see how many viewed, clicked
                through and marked that they applied.
              </p>
            </div>
            <div className="l-ui" data-ui="">
              <p className="l-ui-label">Example opening</p>
              <p className="l-ui-title">Summer Test Intern</p>
              <p className="l-ui-meta">Internship, summer 2027, Electric and Combustion teams</p>
              <dl className="l-ui-counts">
                <div>
                  <dt>Views</dt>
                  <dd>48</dd>
                </div>
                <div>
                  <dt>Clicked through</dt>
                  <dd>21</dd>
                </div>
                <div>
                  <dt>Applied</dt>
                  <dd>9</dd>
                </div>
              </dl>
              <p className="l-ui-route">Students apply on your company site</p>
            </div>
          </div>

          <div className="l-feature-pair">
            <div className="l-feature">
              <div className="l-feature-text">
                <div className="l-feature-head">
                  <h3>Schedule 1-on-1 coffee chats</h3>
                </div>
                <p>Set your open hours once and invite students to pick a slot. No calendar integration required.</p>
              </div>
              <div className="l-ui" data-ui="">
                <p className="l-ui-label">20-minute coffee chats, Central time</p>
                <div className="l-cal" style={{ "--cal-hours": CAL_HOURS } as React.CSSProperties}>
                  <div className="l-cal-gutter" aria-hidden="true">
                    {Array.from({ length: CAL_HOURS }, (_, i) => (
                      <span key={i} style={{ "--at": i * 60 } as React.CSSProperties}>
                        {((CAL_START_HOUR + i + 11) % 12) + 1} {CAL_START_HOUR + i < 12 ? "AM" : "PM"}
                      </span>
                    ))}
                  </div>
                  {CAL_DAYS.map((d) => (
                    <section key={d.day} className="l-cal-day" aria-label={`${d.day} ${d.date}`}>
                      <h4 className="l-cal-date" aria-hidden="true">
                        <span>{d.day}</span>
                        <b>{d.date}</b>
                      </h4>
                      <ol className="l-cal-col">
                        {d.blocks.map((b) => (
                          <li key={b.at} className="l-cal-block" data-kind={b.kind} style={{ "--at": b.at, "--len": b.len } as React.CSSProperties}>
                            {b.kind === "booked" ? (
                              <>
                                <strong>
                                  {b.who?.split(" ")[0]}
                                  <span className="l-cal-wide"> {b.who?.split(" ").slice(1).join(" ")}</span>
                                </strong>
                                <span>
                                  {clock(b.at)}
                                  <span className="l-cal-wide"> to {clock(b.at + b.len)}</span>
                                </span>
                              </>
                            ) : b.kind === "open" ? (
                              <span>
                                {clock(b.at)}
                                <span className="sr-only"> open</span>
                              </span>
                            ) : (
                              <span>Busy</span>
                            )}
                          </li>
                        ))}
                      </ol>
                    </section>
                  ))}
                </div>
              </div>
            </div>

            <div className="l-feature">
              <div className="l-feature-text">
                <div className="l-feature-head">
                  <h3>Share a shortlist</h3>
                </div>
                <p>Send profiles, their work and your notes to the engineering managers who make the call. They open a private link; no account needed.</p>
              </div>
              <div className="l-ui" data-ui="">
                <p className="l-ui-label">Shortlist for Summer Test Intern</p>
                <div className="l-ui-person">
                  <Avatar name="Jordan Reyes" url={null} size={40} className="l-avatar" />
                  <div>
                    <p className="l-ui-title">Jordan Reyes</p>
                    <p className="l-ui-meta">Electrical and Computer Engineering, Electric</p>
                  </div>
                </div>
                <p className="l-ui-note">Ask how Jordan tracked down the motor-controller noise.</p>
                <p className="l-ui-route">Shared with your test lead</p>
              </div>
            </div>
          </div>
        </section>

        {testimonials.length > 0 && (
          <section className="l-voices" id="testimonials" aria-labelledby="voices-title">
            <div className="l-voices-photo">
              <Image src="/photos/combustion-push.jpg" alt="Longhorn Racing members pushing their car out of the paddock" fill sizes="(max-width: 60rem) 100vw, 45vw" />
            </div>
            <div className="l-voices-text">
              <h2 id="voices-title">From recruiters who hire here</h2>
              {testimonials.map((t) => (
                <figure key={t.id} className="l-quote">
                  <blockquote>
                    <p>&ldquo;{t.quote}&rdquo;</p>
                  </blockquote>
                  <figcaption>
                    <strong>{t.name}</strong>
                    {(t.role || t.company) && <span>{[t.role, t.company].filter(Boolean).join(", ")}</span>}
                  </figcaption>
                </figure>
              ))}
            </div>
          </section>
        )}

        <section className="l-cta" aria-labelledby="cta-title">
          <div className="l-cta-stripes" role="img" aria-label="The three stripes of the LHR mark: Solar, Electric and Combustion">
            {TEAMS.map((t) => (
              <span key={t.slug} data-team={t.slug} />
            ))}
          </div>
          <div className="l-cta-text">
            <h2 id="cta-title">Get your hiring team into the directory</h2>
            <p>Search 300+ student engineers, download resumes, and share shortlists with engineering managers who never need an account.</p>
            <div className="l-cta-row">
              <Link href="/partners/request" className="l-button">
                Request Partner access
              </Link>
              <LandingRacer />
            </div>
            <p className="l-action-note">
              Partner-only access. Current Partners receive a sign-in link after officer review. Not a Partner yet? Use the form to ask for our partnership agreements.
            </p>
          </div>
        </section>
      </main>

      <footer className="l-footer">
        <Lockup height={48} />
        <nav className="l-footer-links" aria-label="Footer">
          <a href="https://www.longhornracing.org/" target="_blank" rel="noopener noreferrer">
            Longhorn Racing
          </a>
          <Link href="/login?door=partner">Partner sign in</Link>
          <Link href="/login">Member sign in</Link>
          <Link href="/privacy">Privacy</Link>
        </nav>
        <div className="l-footer-notes">
          <p>Photographs by Longhorn Racing. © {new Date().getFullYear()} Longhorn Racing, The University of Texas at Austin.</p>
          <p>Made by Ishan Singhal</p>
        </div>
      </footer>
    </div>
  );
}
