import type { Metadata } from "next";
import Link from "next/link";
import { Lockup } from "@/components/lockup";
import { ThemeSwitch } from "@/components/theme-switch";
import { PartnerRequestForm } from "@/components/partner-request-form";

export const metadata: Metadata = { title: "Request Partner access" };

export default function PartnerRequestPage() {
  return (
    <div className="standalone">
      <header className="standalone-bar">
        <Link href="/login" className="signin-lockup" aria-label="LHR Careers">
          <Lockup height={44} />
        </Link>
        <ThemeSwitch />
      </header>
      <main className="standalone-main narrow">
        <header className="page-head">
          <h1>Request Partner access</h1>
          <p>
            Directory access is for Longhorn Racing Partner companies only. Current Partners receive a sign-in link after
            an LHR officer reviews your request. Not a Partner yet? Submit your details below and an officer will follow
            up with our partnership agreements.
          </p>
        </header>
        <PartnerRequestForm />
        <p className="door-note mt-[var(--space-lg)]">
          Already have access?{" "}
          <Link href="/login?door=partner" className="link">
            Sign in
          </Link>
        </p>
      </main>
    </div>
  );
}
