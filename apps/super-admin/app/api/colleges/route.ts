import type { NextRequest } from "next/server";
import { getSession } from "@/lib/dal";
import { searchColleges } from "@/lib/colleges";

/**
 * GET /api/colleges?q=iit+madras&limit=20&offset=0
 * College search for the leaderboard's "map a college" picker. Organizers only.
 */
export async function GET(request: NextRequest) {
  const session = await getSession();
  if (!(session?.user as { isAdmin?: boolean } | undefined)?.isAdmin) {
    return Response.json({ error: "Not found." }, { status: 404 });
  }
  const params = request.nextUrl.searchParams;
  const q = (params.get("q") ?? "").slice(0, 80);
  const rawLimit = Number.parseInt(params.get("limit") ?? "20", 10);
  const rawOffset = Number.parseInt(params.get("offset") ?? "0", 10);
  const limit = Number.isFinite(rawLimit) ? Math.min(30, Math.max(1, rawLimit)) : 20;
  const offset = Number.isFinite(rawOffset) ? Math.min(10_000, Math.max(0, rawOffset)) : 0;

  const { colleges, hasMore } = await searchColleges(q, { limit, offset });
  return Response.json(
    { colleges, hasMore, nextOffset: hasMore ? offset + colleges.length : null },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
