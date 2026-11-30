import { NextResponse, type NextRequest } from "next/server";
import { openShare, openSharedFile } from "@/lib/shortlists";

// Resumes and files opened from a shared shortlist: checked against the link, logged against the
// share, then sent to a short-lived signed URL.
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const search = request.nextUrl.searchParams;
  const share = await openShare(id, search.get("t") ?? undefined);
  if (!share) return new NextResponse("This link isn't valid any more.", { status: 404 });

  const url = await openSharedFile(share, search.get("student") ?? "", search.get("what") ?? "", search.get("file"), search.get("download") === "1");
  if (!url) return new NextResponse("This file isn't available.", { status: 404 });

  const response = NextResponse.redirect(url, 303);
  response.headers.set("cache-control", "private, no-store");
  response.headers.set("referrer-policy", "no-referrer");
  return response;
}
