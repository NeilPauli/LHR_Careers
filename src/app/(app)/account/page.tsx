import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { homeFor, requireViewer } from "@/lib/auth";
import { companyFor } from "@/lib/partner";

export const metadata: Metadata = { title: "Account paused" };

export default async function AccountPage() {
  const viewer = await requireViewer();
  if (viewer.status !== "suspended" && !viewer.companyPaused) redirect(homeFor(viewer));
  // A company whose access end date has passed reads differently from one an admin paused.
  const company = viewer.companyPaused ? await companyFor(viewer.id) : null;
  const endedOn = company?.accessEndsAt && new Date(company.accessEndsAt) <= new Date() ? company.accessEndsAt : null;

  return (
    <div className="narrow">
      <header className="page-head">
        {viewer.status === "suspended" ? (
          <>
            <h1>Your account is paused</h1>
            <p>An LHR admin paused access for {viewer.email}. Contact the Longhorn Racing officers to restore it.</p>
          </>
        ) : endedOn ? (
          <>
            <h1>Your company&apos;s access has ended</h1>
            <p>
              LHR Careers access for {company?.name ?? "your company"} ended on{" "}
              {new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "America/Chicago" }).format(new Date(endedOn))}, so the
              student directory and your job posts are unavailable. Contact your Longhorn Racing corporate relations lead to renew it.
            </p>
          </>
        ) : (
          <>
            <h1>Your company&apos;s access is paused</h1>
            <p>Longhorn Racing has paused LHR Careers access for your company, so the student directory and your job posts are unavailable for now. Contact your Longhorn Racing corporate relations lead to restore it.</p>
          </>
        )}
      </header>
    </div>
  );
}
