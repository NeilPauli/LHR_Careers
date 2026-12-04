import Link from "next/link";
import type { Viewer } from "@/lib/auth";
import { Logo } from "@/components/lockup";
import { ListingAlert } from "@/components/listing-alert";
import { NavLink } from "@/components/nav-link";
import { ThemeSwitch } from "@/components/theme-switch";

type NavItem = { href: string; label: string };

function navFor(viewer: Viewer, isVc: boolean): NavItem[] {
  if (viewer.status !== "active" || viewer.companyPaused) return [];
  if (viewer.accountType === "partner") {
    return [
      { href: "/partner/students", label: "Student directory" },
      { href: "/partner/shortlists", label: "Shortlists" },
      { href: "/partner/calendar", label: "Calendar" },
      { href: "/partner/jobs", label: "Jobs" },
      ...(isVc ? [{ href: "/partner/portfolio", label: "Portfolio" }] : []),
      { href: "/partner/company", label: "Company page" },
    ];
  }
  const items: NavItem[] = [
    { href: "/profile", label: "My profile" },
    { href: "/meetings", label: "Meetings" },
    { href: "/jobs", label: "Jobs" },
  ];
  if (viewer.isAdmin || viewer.isTeamLead) items.push({ href: "/admin", label: "Admin" });
  return items;
}

// isVc: the viewer recruits for a VC Partner, which also brings in its portfolio companies.
// unlisted: set for a student Partners can't find yet, which puts a warning on every page.
export function AppShell({
  viewer,
  isVc = false,
  unlisted = null,
  children,
}: {
  viewer: Viewer;
  isVc?: boolean;
  unlisted?: { hidden: boolean } | null;
  children: React.ReactNode;
}) {
  const nav = navFor(viewer, isVc);
  const name = viewer.fullName ?? viewer.email;

  return (
    <div className="shell">
      <header className="shell-bar">
        <div className="shell-bar-inner">
          <Link href="/" className="shell-brand">
            <Logo height={22} />
            <span className="shell-product">Careers</span>
          </Link>

          {nav.length > 0 && (
            <nav className="shell-nav" aria-label="Main">
              {nav.map((item) => (
                <NavLink key={item.href} href={item.href}>
                  {item.label}
                </NavLink>
              ))}
            </nav>
          )}

          <div className="shell-account">
            <span className="shell-name" title={viewer.email}>
              {name}
            </span>
            <form action="/auth/signout" method="post" data-leaves-page>
              <button type="submit" className="btn btn-quiet">
                Sign out
              </button>
            </form>
          </div>

          <details className="shell-menu">
            <summary className="btn btn-secondary">Menu</summary>
            <div className="shell-menu-sheet">
              {nav.map((item) => (
                <NavLink key={item.href} href={item.href}>
                  {item.label}
                </NavLink>
              ))}
              <p className="shell-menu-name">{name}</p>
              <form action="/auth/signout" method="post" data-leaves-page>
                <button type="submit" className="btn btn-secondary btn-block">
                  Sign out
                </button>
              </form>
            </div>
          </details>
          <ThemeSwitch />
        </div>
      </header>
      {unlisted && <ListingAlert hidden={unlisted.hidden} />}
      <main className="shell-main">{children}</main>
    </div>
  );
}
