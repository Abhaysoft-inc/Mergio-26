import type { NextRequest } from "next/server";
import { createUnsubscribeHandlers } from "@/lib/unsubscribe-route";

const handlers = createUnsubscribeHandlers();

/**
 * GET /api/v1/unsubscribe?token=...
 * Validates the per-category HMAC token and renders a confirmation form without mutating preferences.
 */
export async function GET(request: NextRequest) {
  return handlers.GET(request);
}

/**
 * POST /api/v1/unsubscribe?token=...
 * Executes the unsubscribe (supports confirmation form submissions, JSON, and RFC 8058 one-click POST).
 */
export async function POST(request: NextRequest) {
  return handlers.POST(request);
}
