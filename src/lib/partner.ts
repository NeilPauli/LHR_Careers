import "server-only";
import { cache } from "react";
import { logoUrl } from "@/lib/partner-options";
import { createClient } from "@/lib/supabase/server";
import { TEAMS, isTeamSlug, type TeamSlug } from "@/lib/teams";

export type Company = {
  id: string;
  name: string;
  website: string | null;
  description: string | null;
  logoPath: string | null;
  logoUrl: string | null;
  tier: string | null;
  // The teams whose students it may see; every team unless an admin limited it.
  teams: TeamSlug[];
  limitedTeams: boolean;
  accessEndsAt: string | null;
  kind: "company" | "vc";
  portfolioLimit: number;
};

// The company a Partner recruiter belongs to, read as them (row-level security applies).
export const companyFor = cache(async (userId: string): Promise<Company | null> => {
  const supabase = await createClient();
  const { data } = await supabase
    .from("partner_members")
    .select("partner_companies(id, name, website, description, logo_path, kind, portfolio_limit, access_expires_at, partner_tiers(name), partner_company_teams(team))")
    .eq("user_id", userId)
    .maybeSingle();
  const row = data?.partner_companies as unknown as {
    id: string;
    name: string;
    website: string | null;
    description: string | null;
    logo_path: string | null;
    kind: "company" | "vc";
    portfolio_limit: number;
    access_expires_at: string | null;
    partner_tiers: { name: string } | null;
    partner_company_teams: { team: string }[];
  } | null;
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    website: row.website,
    description: row.description,
    logoPath: row.logo_path,
    logoUrl: logoUrl(row.logo_path),
    tier: row.partner_tiers?.name ?? null,
    ...scope(row.partner_company_teams),
    accessEndsAt: row.access_expires_at,
    kind: row.kind,
    portfolioLimit: row.portfolio_limit,
  };
});

export type Colleague = { id: string; name: string | null; email: string; title: string | null };

// Everyone at the company with a recruiter account.
export async function colleaguesAt(companyId: string): Promise<Colleague[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("partner_members")
    .select("user_id, title, profiles(full_name, email)")
    .eq("company_id", companyId)
    .order("created_at");
  return ((data ?? []) as unknown as { user_id: string; title: string | null; profiles: { full_name: string | null; email: string } | null }[]).map(
    (row) => ({ id: row.user_id, name: row.profiles?.full_name ?? null, email: row.profiles?.email ?? "", title: row.title }),
  );
}

function scope(rows: { team: string }[]): { teams: TeamSlug[]; limitedTeams: boolean } {
  const chosen = rows.map((row) => row.team).filter(isTeamSlug);
  const all = TEAMS.map((team) => team.slug);
  return chosen.length && chosen.length < all.length
    ? { teams: all.filter((slug) => chosen.includes(slug)), limitedTeams: true }
    : { teams: all, limitedTeams: false };
}
