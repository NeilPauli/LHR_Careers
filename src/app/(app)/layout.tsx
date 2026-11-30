import { AppShell } from "@/components/app-shell";
import { requireViewer } from "@/lib/auth";
import { companyFor } from "@/lib/partner";
import { createClient } from "@/lib/supabase/server";

export default async function SignedInLayout({ children }: { children: React.ReactNode }) {
  const viewer = await requireViewer();
  const company = viewer.accountType === "partner" && viewer.status === "active" && !viewer.companyPaused ? await companyFor(viewer.id) : null;
  const listing = await listingFor(viewer);
  return (
    <AppShell viewer={viewer} isVc={company?.kind === "vc"} unlisted={listing}>
      {children}
    </AppShell>
  );
}

// For an active student: null once Partners can find them, otherwise why they can't.
// is_listable is the same rule the Student directory uses, so this can't drift from it.
async function listingFor(viewer: Awaited<ReturnType<typeof requireViewer>>) {
  if (viewer.accountType !== "member" || viewer.status !== "active" || !viewer.team) return null;
  const supabase = await createClient();
  const [listable, student] = await Promise.all([
    supabase.rpc("is_listable", { p_student: viewer.id }),
    supabase.from("students").select("visible").eq("user_id", viewer.id).maybeSingle(),
  ]);
  if (listable.error || listable.data === true) return null;
  return { hidden: student.data ? !student.data.visible : false };
}
