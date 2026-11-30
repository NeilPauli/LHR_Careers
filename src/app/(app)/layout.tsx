import { AppShell } from "@/components/app-shell";
import { requireViewer } from "@/lib/auth";
import { companyFor } from "@/lib/partner";

export default async function SignedInLayout({ children }: { children: React.ReactNode }) {
  const viewer = await requireViewer();
  const company = viewer.accountType === "partner" && viewer.status === "active" && !viewer.companyPaused ? await companyFor(viewer.id) : null;
  return (
    <AppShell viewer={viewer} isVc={company?.kind === "vc"}>
      {children}
    </AppShell>
  );
}
