import { NextResponse, type NextRequest } from "next/server";
import { sponsorCodeParamSchema } from "@/lib/schemas";
import { assertSameOrigin, errorResponse, json } from "@/server/http/handler";
import { AppError } from "@/server/http/errors";
import { enforcePublicLimit } from "@/server/security/public-limits";
import { checkSponsorCode } from "@/server/services/associates-public";

/** Public Sponsor Code check: `{ valid: boolean }` only. The sponsor is never named (Q-W4-16 default). Throttled per address. */
export async function GET(
  req: NextRequest,
  ctx: { params: Promise<{ code: string }> },
): Promise<NextResponse> {
  try {
    assertSameOrigin(req);
    await enforcePublicLimit(req, "sponsor_check");
    const parsed = sponsorCodeParamSchema.safeParse((await ctx.params).code);
    if (!parsed.success) return json({ valid: false });
    return json({ valid: await checkSponsorCode(parsed.data) });
  } catch (e) {
    if (e instanceof AppError) return errorResponse(e);
    console.error("SPONSOR_CHECK_FAILED:", e instanceof Error ? e.message : "unknown");
    return errorResponse(new AppError(500, "INTERNAL", "Something went wrong."));
  }
}
