import type { Metadata } from "next";
import Link from "next/link";
import { Lockup } from "@/components/lockup";
import { ThemeSwitch } from "@/components/theme-switch";
import { ModelPreviewButton } from "@/components/model-preview-button";
import { openShare, recordShareView, sharedStudents } from "@/lib/shortlists";
import { teamName } from "@/lib/teams";

export const metadata: Metadata = { title: "Shared shortlist", robots: { index: false, follow: false }, referrer: "no-referrer" };

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const FILE_LABEL = { file: "Download", video: "Watch", video_link: "Watch" } as const;

// A shortlist sent to a colleague: no account, just the link. Only students the sharing company
// can still see are shown, and every resume or file opened is logged against this link.
export default async function SharedShortlistPage({ params, searchParams }: Props) {
  const [{ id }, search] = await Promise.all([params, searchParams]);
  const token = typeof search.t === "string" ? search.t : undefined;
  const share = await openShare(id, token);

  if (!share || !token) {
    return (
      <div className="standalone">
        <header className="standalone-bar">
          <Lockup height={44} />
          <ThemeSwitch />
        </header>
        <main className="standalone-main narrow">
          <header className="page-head">
            <h1>This link doesn&apos;t work</h1>
            <p>It may have expired or been turned off, or been copied only in part. Ask the colleague who sent it to share the list again.</p>
          </header>
        </main>
      </div>
    );
  }

  const [{ students, hidden }] = await Promise.all([sharedStudents(share, token), recordShareView(share.id)]);
  const expires = new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", timeZone: "America/Chicago" }).format(new Date(share.expiresAt));

  return (
    <div className="standalone">
      <header className="standalone-bar standalone-bar-wide">
        <Lockup height={44} />
        <ThemeSwitch />
      </header>
      <main className="standalone-main standalone-main-wide">
        <header className="page-head">
          <h1>{share.list.name}</h1>
          <p>
            {share.sharedBy} at {share.company.name} shared {students.length} Longhorn Racing {students.length === 1 ? "student" : "students"} with you. This link is for{" "}
            {share.email} and works until {expires}. Please keep their details inside {share.company.name}.
          </p>
        </header>
        {share.note && (
          <blockquote className="book-message">
            <p>{share.note}</p>
            <footer>{share.sharedBy}</footer>
          </blockquote>
        )}

        {students.length === 0 ? (
          <p className="notice notice-pending">Nobody on this list is available to view right now.</p>
        ) : (
          <ol className="shared-list">
            {students.map((student) => (
              <li key={student.id} className="panel shared-card">
                <div className="shared-card-head">
                  <h2>{student.name}</h2>
                  <p className="cell-secondary">{[teamName(student.team), student.subsystem, student.position].filter(Boolean).join(", ")}</p>
                </div>
                <dl className="shared-facts">
                  {student.major && (
                    <div>
                      <dt>Major</dt>
                      <dd>{student.major}</dd>
                    </div>
                  )}
                  {student.graduation && (
                    <div>
                      <dt>Graduates</dt>
                      <dd>{student.graduation}</dd>
                    </div>
                  )}
                </dl>
                {student.focus && <p className="shared-focus">{student.focus}</p>}
                {student.skills.length > 0 && (
                  <ul className="pv-skills" aria-label="Skills">
                    {student.skills.map((skill) => (
                      <li key={skill}>{skill}</li>
                    ))}
                  </ul>
                )}
                {student.note && (
                  <p className="shared-note">
                    <span className="field-label">Note from {share.company.name}</span> {student.note}
                  </p>
                )}
                <div className="shared-actions">
                  {student.resumeHref && (
                    <>
                      <a className="btn btn-primary" href={student.resumeHref} target="_blank" rel="noopener noreferrer">
                        Resume<span className="sr-only"> for {student.name}, opens in a new tab</span>
                      </a>
                      <a className="btn btn-secondary" href={`${student.resumeHref}&download=1`}>
                        Download<span className="sr-only"> {student.name}&apos;s resume</span>
                      </a>
                    </>
                  )}
                </div>
                {student.files.length > 0 && (
                  <ul className="invite-list">
                    {student.files.map((file) => (
                      <li key={file.id}>
                        <span>{file.name}</span>
                        {file.previewHref ? (
                          <ModelPreviewButton url={file.previewHref} fileName={file.name} downloadUrl={file.href} />
                        ) : (
                          <a className="link" href={file.href} target="_blank" rel="noopener noreferrer">
                            {FILE_LABEL[file.kind]}
                            <span className="sr-only"> {file.name}</span>
                          </a>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ol>
        )}
        {hidden > 0 && (
          <p className="field-hint shared-hidden">
            {hidden} {hidden === 1 ? "student on this list is" : "students on this list are"} no longer available to view.
          </p>
        )}
        <p className="field-hint shared-foot">
          Shared through LHR Careers, Longhorn Racing&apos;s recruiting site. Want your own access?{" "}
          <Link href="/partners/request" className="link">
            Request Partner access
          </Link>
        </p>
      </main>
    </div>
  );
}
