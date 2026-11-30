// Labels shared by the admin member screens.

export const STATUS_LABEL: Record<string, string> = {
  active: "Active",
  pending: "Waiting to join",
  rejected: "Declined",
  suspended: "Paused",
};

type FileSummary = { kind: string; file_name: string; preview_path: string | null };

export type StudentSummary = {
  major: string | null;
  grad_year: number | null;
  visible: boolean;
  resume_path: string | null;
  student_files?: FileSummary[];
} | null;

// Mirrors public.has_showcase: a CAD model, photo or video.
const SHOWCASE_FILE = /\.(step|stp|stl|png|jpe?g|webp|gif|heic|heif)$/i;
const hasShowcase = (files: FileSummary[]) => files.some((f) => f.kind !== "file" || f.preview_path !== null || SHOWCASE_FILE.test(f.file_name));

// What Partners see of a member: listed in the Student directory, hidden by the student, or not yet
// listed (unfinished, or no work uploaded).
export function profileState(student: StudentSummary) {
  if (!student) return "No profile yet";
  if (!student.resume_path || !student.major || !student.grad_year) return "Unfinished";
  if (!student.visible) return "Hidden from Partners";
  if (student.student_files && !hasShowcase(student.student_files)) return "No work uploaded yet";
  return "In the student directory";
}
