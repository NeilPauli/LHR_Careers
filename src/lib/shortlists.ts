import "server-only";
import { publicEnv } from "@/lib/env";
import { signStudentFile, type AccessKind } from "@/lib/resume-book";
import { createAdminClient } from "@/lib/supabase/admin";
import { graduationLabel, videoLink, type GradSemester } from "@/lib/student-options";
import type { TeamSlug } from "@/lib/teams";

// Shared shortlists: a link for one colleague at the sharer's company, without an account. The
// link's secret is 32 random bytes; only its SHA-256 is stored. Every read goes through the admin
// client after checking the secret, the expiry, the revocation and, per student, that the sharing
// company can still see them.

export const SHARE_DAYS = 30;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function toBase64Url(bytes: Uint8Array) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function newShareToken() {
  return toBase64Url(crypto.getRandomValues(new Uint8Array(32)));
}

export async function hashShareToken(token: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function shareUrl(shareId: string, token: string) {
  return `${publicEnv.siteUrl}/shortlist/${shareId}?t=${token}`;
}

// The domain part of an address, for the same-company rule.
export function emailDomain(email: string) {
  return email.split("@")[1]?.toLowerCase().trim() ?? "";
}

// The same domain, or one a subdomain of the other (talent.acme.com and acme.com). Comparing only
// the last two labels would let acme.co.uk share with any other .co.uk company.
export function sameCompanyDomain(a: string, b: string) {
  const x = emailDomain(a);
  const y = emailDomain(b);
  if (!x || !y || !x.includes(".") || !y.includes(".")) return false;
  return x === y || x.endsWith(`.${y}`) || y.endsWith(`.${x}`);
}

// Free mailboxes don't identify a company, so a share to one is refused even when the sharer's own
// address is on the same service.
const FREE_MAIL = new Set(["gmail.com", "googlemail.com", "outlook.com", "hotmail.com", "live.com", "yahoo.com", "icloud.com", "me.com", "aol.com", "proton.me", "protonmail.com", "gmx.com"]);
export function isFreeMail(email: string) {
  return FREE_MAIL.has(emailDomain(email));
}

// ── Opening a link ───────────────────────────────────────────────────────

export type OpenShare = {
  id: string;
  email: string;
  note: string | null;
  expiresAt: string;
  list: { id: string; name: string };
  company: { id: string; name: string };
  sharedBy: string;
};

function equal(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// The share, when the token matches and the link is live; null otherwise (all failures look alike).
export async function openShare(shareId: string, token: string | undefined): Promise<OpenShare | null> {
  if (!UUID.test(shareId) || !token || !/^[\w-]{20,80}$/.test(token)) return null;
  const admin = createAdminClient();
  const { data } = await admin
    .from("shortlist_shares")
    .select("id, email, note, token_hash, expires_at, revoked_at, shortlist_id, sharer:created_by(full_name, email), shortlists(id, name, company_id, partner_companies(id, name, active, access_expires_at))")
    .eq("id", shareId)
    .maybeSingle();
  const row = data as unknown as {
    id: string;
    email: string;
    note: string | null;
    token_hash: string;
    expires_at: string;
    revoked_at: string | null;
    sharer: { full_name: string | null; email: string } | null;
    shortlists: { id: string; name: string; company_id: string; partner_companies: { id: string; name: string; active: boolean; access_expires_at: string | null } | null } | null;
  } | null;
  if (!row || !row.shortlists?.partner_companies) return null;
  if (!equal(row.token_hash, await hashShareToken(token))) return null;
  if (row.revoked_at || new Date(row.expires_at) < new Date()) return null;
  const company = row.shortlists.partner_companies;
  if (!company.active || (company.access_expires_at && new Date(company.access_expires_at) < new Date())) return null;
  return {
    id: row.id,
    email: row.email,
    note: row.note,
    expiresAt: row.expires_at,
    list: { id: row.shortlists.id, name: row.shortlists.name },
    company: { id: company.id, name: company.name },
    sharedBy: row.sharer?.full_name?.trim() || row.sharer?.email || "A recruiter",
  };
}

export async function recordShareView(shareId: string) {
  const admin = createAdminClient();
  const { data } = await admin.from("shortlist_shares").select("view_count").eq("id", shareId).maybeSingle();
  await admin
    .from("shortlist_shares")
    .update({ last_viewed_at: new Date().toISOString(), view_count: (data?.view_count ?? 0) + 1 })
    .eq("id", shareId);
}

async function canSee(companyId: string, studentId: string) {
  const { data } = await createAdminClient().rpc("company_can_see_student", { p_company: companyId, p_student: studentId });
  return data === true;
}

// ── The students on a shared list ────────────────────────────────────────

// previewHref: a CAD model's 3D preview, opened in the viewer on the page.
export type SharedFile = { id: string; name: string; kind: "file" | "video" | "video_link"; href: string; previewHref: string | null };

export type SharedStudent = {
  id: string;
  name: string;
  team: TeamSlug | null;
  subsystem: string | null;
  position: string | null;
  major: string | null;
  graduation: string | null;
  focus: string | null;
  skills: string[];
  note: string | null;
  resumeHref: string | null;
  files: SharedFile[];
};

export async function sharedStudents(share: OpenShare, token: string): Promise<{ students: SharedStudent[]; hidden: number }> {
  const admin = createAdminClient();
  const { data: entries } = await admin.from("shortlist_entries").select("student_id, note, added_at").eq("shortlist_id", share.list.id).order("added_at");
  const all = entries ?? [];
  const visible = (await Promise.all(all.map(async (entry) => ((await canSee(share.company.id, entry.student_id)) ? entry : null)))).filter(
    (entry): entry is NonNullable<typeof entry> => entry !== null,
  );
  if (!visible.length) return { students: [], hidden: all.length };

  const ids = visible.map((entry) => entry.student_id);
  const [{ data: rows }, { data: files }, { data: skills }] = await Promise.all([
    admin
      .from("students")
      .select("user_id, team, position, major, grad_year, grad_semester, grad_month, technical_focus, resume_path, subsystems(name), profiles(full_name, email)")
      .in("user_id", ids),
    admin.from("student_files").select("id, student_id, kind, file_name, url, preview_path, created_at").in("student_id", ids).order("created_at"),
    admin.from("student_skills").select("student_id, skills(name)").in("student_id", ids),
  ]);

  const base = `/shortlist/${share.id}/open?t=${encodeURIComponent(token)}`;
  const byId = new Map(
    ((rows ?? []) as unknown as {
      user_id: string;
      team: TeamSlug | null;
      position: string | null;
      major: string | null;
      grad_year: number | null;
      grad_semester: GradSemester | null;
      grad_month: number | null;
      technical_focus: string | null;
      resume_path: string | null;
      subsystems: { name: string } | null;
      profiles: { full_name: string | null; email: string } | null;
    }[]).map((row) => [row.user_id, row]),
  );

  const students = visible.flatMap((entry): SharedStudent[] => {
    const row = byId.get(entry.student_id);
    if (!row) return [];
    const mine = (files ?? []).filter((file) => file.student_id === row.user_id);
    return [
      {
        id: row.user_id,
        name: row.profiles?.full_name?.trim() || row.profiles?.email || "Student",
        team: row.team,
        subsystem: row.subsystems?.name ?? null,
        position: row.position,
        major: row.major,
        graduation: graduationLabel(row.grad_year, row.grad_month, row.grad_semester),
        focus: row.technical_focus,
        skills: ((skills ?? []) as unknown as { student_id: string; skills: { name: string } | null }[])
          .filter((s) => s.student_id === row.user_id && s.skills)
          .map((s) => s.skills!.name)
          .sort(),
        note: entry.note,
        resumeHref: row.resume_path ? `${base}&student=${row.user_id}&what=resume` : null,
        files: mine.flatMap((file): SharedFile[] => {
          if (file.kind === "video_link") return file.url && videoLink(file.url) ? [{ id: file.id, name: file.file_name, kind: "video_link", href: file.url, previewHref: null }] : [];
          const href = `${base}&student=${row.user_id}&what=${file.kind}&file=${file.id}`;
          const previewHref = file.kind === "file" && file.preview_path ? `${base}&student=${row.user_id}&what=model&file=${file.id}` : null;
          return [{ id: file.id, name: file.file_name, kind: file.kind, href, previewHref }];
        }),
      },
    ];
  });
  return { students, hidden: all.length - students.length };
}

// A signed URL for a resume or file opened from a shared link, logged against the share.
export async function openSharedFile(share: OpenShare, studentId: string, what: string, fileId: string | null, download: boolean): Promise<string | null> {
  if (!UUID.test(studentId) || (fileId && !UUID.test(fileId))) return null;
  const { data: entry } = await createAdminClient().from("shortlist_entries").select("student_id").eq("shortlist_id", share.list.id).eq("student_id", studentId).maybeSingle();
  if (!entry || !(await canSee(share.company.id, studentId))) return null;
  const by = { shareId: share.id, companyId: share.company.id };

  if (what === "resume") return signStudentFile(studentId, download ? "resume_download" : "resume_view", undefined, by);
  if (what === "file" && fileId) return signStudentFile(studentId, "portfolio_download" satisfies AccessKind, fileId, by);
  // The 3D viewer fetches the model's preview mesh; logged as a view, like on a Partner's own page.
  if (what === "model" && fileId) return signStudentFile(studentId, "portfolio_view", fileId, by);
  if (what === "video" && fileId) {
    const admin = createAdminClient();
    const { data: file } = await admin.from("student_files").select("path").eq("id", fileId).eq("student_id", studentId).eq("kind", "video").maybeSingle();
    if (!file?.path) return null;
    const { data: signed } = await admin.storage.from("videos").createSignedUrl(file.path, 60 * 60);
    return signed?.signedUrl ?? null;
  }
  return null;
}
