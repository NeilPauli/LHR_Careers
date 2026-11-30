import "server-only";
import { createClient } from "@/lib/supabase/server";
import { videoLink, type CareerInterest, type Citizenship, type GradSemester, type VideoLink } from "@/lib/student-options";

export type StudentRow = {
  subsystem_id: string | null;
  position: string | null;
  major: string | null;
  grad_year: number | null;
  grad_semester: GradSemester | null;
  grad_month: number | null;
  gpa: number | null;
  gpa_visible: boolean;
  career_interest: CareerInterest | null;
  technical_focus: string | null;
  project_experience: string | null;
  citizenship: Citizenship | null;
  linkedin_url: string | null;
  github_url: string | null;
  portfolio_url: string | null;
  resume_path: string | null;
  resume_updated_at: string | null;
  visible: boolean;
  photo_path: string | null;
};

export type Skill = { id: string; name: string; category: string };
export type Subsystem = { id: string; name: string };
// A portfolio piece: a file to download, a short uploaded video, or a link to a video hosted elsewhere.
export type PortfolioPiece = { id: string; fileName: string } & (
  // previewUrl: the 3D mesh of a STEP or STL model.
  | { kind: "file"; sizeBytes: number; url: string | null; previewUrl: string | null }
  | { kind: "video"; sizeBytes: number; seconds: number | null; url: string | null }
  | ({ kind: "video_link"; url: string } & VideoLink)
);

export type StudentProfile = {
  student: StudentRow | null;
  subsystems: Subsystem[];
  skills: Skill[];
  skillIds: string[];
  files: PortfolioPiece[];
  resumeUrl: string | null;
  photoUrl: string | null;
};

const SIGNED_URL_SECONDS = 60 * 60;

// Everything the profile editor shows, read as the student (row-level security applies).
export async function loadStudentProfile(userId: string, team: string): Promise<StudentProfile> {
  const supabase = await createClient();

  const [student, subsystems, skills, chosen, files] = await Promise.all([
    supabase
      .from("students")
      .select(
        "subsystem_id, position, major, grad_year, grad_semester, grad_month, gpa, gpa_visible, career_interest, technical_focus, project_experience, citizenship, linkedin_url, github_url, portfolio_url, resume_path, resume_updated_at, visible, photo_path",
      )
      .eq("user_id", userId)
      .maybeSingle(),
    supabase.from("subsystems").select("id, name, active").eq("team", team).order("sort"),
    supabase.from("skills").select("id, name, category, active").order("category").order("name"),
    supabase.from("student_skills").select("skill_id").eq("student_id", userId),
    supabase
      .from("student_files")
      .select("id, kind, path, url, file_name, size_bytes, video_seconds, preview_path")
      .eq("student_id", userId)
      .order("created_at"),
  ]);

  const row = (student.data as StudentRow | null) ?? null;
  const skillIds = ((chosen.data ?? []) as { skill_id: string }[]).map((s) => s.skill_id);
  // Entries an admin has hidden stay available to the students who already picked them.
  const subsystemList = ((subsystems.data ?? []) as (Subsystem & { active: boolean })[])
    .filter((sub) => sub.active || sub.id === row?.subsystem_id)
    .map(({ id, name }) => ({ id, name }));
  const skillList = ((skills.data ?? []) as (Skill & { active: boolean })[])
    .filter((skill) => skill.active || skillIds.includes(skill.id))
    .map(({ id, name, category }) => ({ id, name, category }));
  const fileRows = (files.data ?? []) as PieceRow[];

  const sign = (bucket: string, path: string | null | undefined, download?: string) =>
    path ? supabase.storage.from(bucket).createSignedUrl(path, SIGNED_URL_SECONDS, download ? { download } : undefined) : Promise.resolve(null);
  const [resume, photo, previews, ...signed] = await Promise.all([
    sign("resumes", row?.resume_path),
    sign("photos", row?.photo_path),
    Promise.all(fileRows.map((file) => sign("portfolio", file.preview_path))),
    // Files download under their own name; videos play in the page.
    ...fileRows.map((file) => (file.kind === "video" ? sign("videos", file.path) : sign("portfolio", file.path, file.file_name))),
  ]);

  return {
    student: row ? { ...row, gpa: row.gpa === null ? null : Number(row.gpa) } : null,
    subsystems: subsystemList,
    skills: skillList,
    skillIds,
    files: fileRows.flatMap((file, i) => {
      const piece = toPiece(file, signed[i]?.data?.signedUrl ?? null, previews[i]?.data?.signedUrl ?? null);
      return piece ? [piece] : [];
    }),
    resumeUrl: resume?.data?.signedUrl ?? null,
    photoUrl: photo?.data?.signedUrl ?? null,
  };
}

type PieceRow = {
  id: string;
  kind: "file" | "video" | "video_link";
  path: string | null;
  url: string | null;
  file_name: string;
  size_bytes: number | null;
  video_seconds: number | null;
  preview_path: string | null;
};

function toPiece(row: PieceRow, signedUrl: string | null, previewUrl: string | null): PortfolioPiece | null {
  const base = { id: row.id, fileName: row.file_name };
  if (row.kind === "video") return { ...base, kind: "video", sizeBytes: row.size_bytes ?? 0, seconds: row.video_seconds, url: signedUrl };
  if (row.kind === "video_link") {
    const link = row.url ? videoLink(row.url) : null;
    return link && row.url ? { ...base, kind: "video_link", url: row.url, ...link } : null;
  }
  return { ...base, kind: "file", sizeBytes: row.size_bytes ?? 0, url: signedUrl, previewUrl };
}

export type Readiness = {
  missingForPartners: string[];
  steps: { label: string; done: boolean }[];
};

// Partners look at the work, not just the resume: a 3D model, a photo or a video. Mirrors
// public.has_showcase() in the database, which is what actually lists a profile.
const SHOWCASE_FILE = /\.(step|stp|stl|png|jpe?g|webp|gif|heic|heif)$/i;

export function isShowcase(piece: PortfolioPiece) {
  return piece.kind !== "file" || piece.previewUrl !== null || SHOWCASE_FILE.test(piece.fileName);
}

// What Partners need before the profile appears in the Student directory, plus what makes it strong.
export function readiness(student: StudentRow | null, skillCount: number, pieces: PortfolioPiece[]): Readiness {
  const s = student;
  const required = [
    { label: "Resume", done: Boolean(s?.resume_path), missing: "your resume" },
    { label: "Major", done: Boolean(s?.major), missing: "your major" },
    { label: "Graduation date", done: Boolean(s?.grad_year && (s?.grad_month || s?.grad_semester)), missing: "your graduation date" },
    { label: "A CAD model, photo or video", done: pieces.some(isShowcase), missing: "a CAD model, photo or video of your work" },
  ];
  const steps = [
    ...required.map(({ label, done }) => ({ label, done })),
    { label: "Subsystem and role", done: Boolean(s?.subsystem_id && s?.position) },
    { label: "Work authorization", done: Boolean(s?.citizenship) },
    { label: "What you built on the car", done: Boolean(s?.technical_focus && s?.project_experience) },
    { label: "Three or more skills", done: skillCount >= 3 },
    { label: "LinkedIn", done: Boolean(s?.linkedin_url) },
  ];
  return { missingForPartners: required.filter((r) => !r.done).map((r) => r.missing), steps };
}

// ── What a Partner sees ──────────────────────────────────────────────────
// One shape for the resume book (phase 3) and the student's own preview, so the preview can't drift.

export type PartnerView = {
  fullName: string;
  email: string;
  avatarUrl: string | null;
  team: string;
  subsystem: string | null;
  position: string | null;
  major: string | null;
  gradSemester: GradSemester | null;
  gradMonth: number | null;
  gradYear: number | null;
  gpa: number | null;
  careerInterest: CareerInterest | null;
  citizenship: Citizenship | null;
  technicalFocus: string | null;
  projectExperience: string | null;
  links: { linkedin: string | null; github: string | null; site: string | null };
  skills: string[];
  resume: { viewUrl: string; downloadUrl: string } | null;
  files: PortfolioPiece[];
};

// The student's own data, masked the way the resume_book view masks it for Partners.
export async function previewForPartners(
  viewer: { id: string; email: string; fullName: string | null; avatarUrl: string | null },
  team: string,
  profile: StudentProfile,
): Promise<PartnerView> {
  const s = profile.student;
  const name = viewer.fullName?.trim() || viewer.email;
  let resume: PartnerView["resume"] = null;

  if (s?.resume_path && profile.resumeUrl) {
    const supabase = await createClient();
    const { data } = await supabase.storage
      .from("resumes")
      .createSignedUrl(s.resume_path, SIGNED_URL_SECONDS, { download: `${name.replace(/[^\w]+/g, "-")}-Resume.pdf` });
    resume = { viewUrl: profile.resumeUrl, downloadUrl: data?.signedUrl ?? profile.resumeUrl };
  }

  return {
    fullName: name,
    email: viewer.email,
    avatarUrl: profile.photoUrl ?? viewer.avatarUrl,
    team,
    subsystem: profile.subsystems.find((sub) => sub.id === s?.subsystem_id)?.name ?? null,
    position: s?.position ?? null,
    major: s?.major ?? null,
    gradSemester: s?.grad_semester ?? null,
    gradMonth: s?.grad_month ?? null,
    gradYear: s?.grad_year ?? null,
    gpa: s?.gpa_visible ? s.gpa : null,
    careerInterest: s?.career_interest ?? null,
    citizenship: s?.citizenship ?? null,
    technicalFocus: s?.technical_focus ?? null,
    projectExperience: s?.project_experience ?? null,
    links: { linkedin: s?.linkedin_url ?? null, github: s?.github_url ?? null, site: s?.portfolio_url ?? null },
    skills: profile.skills.filter((skill) => profile.skillIds.includes(skill.id)).map((skill) => skill.name),
    resume,
    files: profile.files,
  };
}
