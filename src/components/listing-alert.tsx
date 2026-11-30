"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

// Shown on every page to a student whose profile isn't in the Student directory, so they can't
// miss it. The profile page has its own, fuller banner, so the band steps aside there.
export function ListingAlert({ hidden }: { hidden: boolean }) {
  const pathname = usePathname();
  if (pathname === "/profile") return null;
  return (
    <div className="listing-alert" role="status">
      <div className="listing-alert-inner">
        <p>
          <strong>Recruiters can&apos;t see your profile.</strong>{" "}
          {hidden ? "You've hidden it from Partners." : "Finish it to show up in the student directory."}
        </p>
        <Link href="/profile" className="btn btn-secondary listing-alert-btn">
          {hidden ? "Show my profile" : "Finish my profile"}
        </Link>
      </div>
    </div>
  );
}
