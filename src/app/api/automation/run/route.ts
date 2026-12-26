import type { NextRequest } from "next/server";
import { schedulerSecretMatches } from "@/lib/strategy/automation";
import { runEnabledAutomations } from "@/lib/strategy/automation-service";

function suppliedSecret(request: NextRequest): string | null {
  const authorization = request.headers.get("authorization");
  if (authorization?.startsWith("Bearer ")) return authorization.slice("Bearer ".length);
  // The header form is useful for a local scheduler; production Vercel cron uses Bearer.
  return request.headers.get("x-cron-secret");
}

/** A page-independent entry point. Only the scheduler secret authorizes this route. */
export async function POST(request: NextRequest) {
  const expected = process.env.AUTOMATION_SCHEDULER_SECRET || process.env.CRON_SECRET;
  if (!expected) return Response.json({ problem: "The scheduler secret is not configured." }, { status: 503 });
  if (!schedulerSecretMatches(suppliedSecret(request), expected)) {
    return Response.json({ problem: "Unauthorized scheduler request." }, { status: 401 });
  }
  try {
    const result = await runEnabledAutomations();
    return Response.json(result);
  } catch (error) {
    console.error("[automation] batch could not start:", error);
    return Response.json(
      { problem: "The automation batch could not start. No user session or browser page is required." },
      { status: 500 },
    );
  }
}

export function GET() {
  return Response.json({ problem: "Method not allowed." }, { status: 405, headers: { Allow: "POST" } });
}
