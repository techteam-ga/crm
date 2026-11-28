import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { z, type ZodType } from "zod";
import type { PermissionAction } from "@/lib/constants";
import { AuthUnavailableError } from "@/server/auth/ports";
import { clientMeta, type ClientMeta } from "@/server/auth/request-meta";
import { loadSession, type Session } from "@/server/auth/session";
import { can, hasAction } from "@/lib/permissions";
import {
  hasDuplicateTopLevelKeys,
  isJsonContentType,
  readBoundedText,
} from "@/server/security/body-limit";
import { AppError, mapDbError } from "./errors";

export type Params = Record<string, string>;
type RouteContext = { params: Promise<Params> };

export type HandlerArgs<B, Q> = {
  req: NextRequest;
  session: Session;
  body: B;
  query: Q;
  params: Params;
  meta: ClientMeta;
};
export type PublicArgs<B> = { req: NextRequest; body: B; meta: ClientMeta };

const noStore = { "Cache-Control": "no-store" };
export const json = (data: unknown, status = 200) =>
  NextResponse.json({ data }, { status, headers: noStore });
export const errorResponse = (e: AppError) =>
  NextResponse.json(
    { error: { code: e.code, message: e.message, fields: e.fields } },
    { status: e.status, headers: noStore },
  );

/** CSRF defence for cookie-authenticated mutations: same-origin only. */
export function assertSameOrigin(req: Pick<NextRequest, "method" | "headers">) {
  if (req.method === "GET" || req.method === "HEAD") return;
  const origin = req.headers.get("origin");
  const host = req.headers.get("host");
  if (origin) {
    let ok = false;
    try {
      ok = new URL(origin).host === host;
    } catch {
      ok = false;
    }
    if (!ok) throw new AppError(403, "CSRF", "Cross-origin request refused.");
  } else {
    const site = req.headers.get("sec-fetch-site");
    if (site && site !== "same-origin" && site !== "none")
      throw new AppError(403, "CSRF", "Cross-origin request refused.");
  }
}

async function parseInput<T>(
  schema: ZodType<T> | undefined,
  raw: () => Promise<unknown>,
): Promise<T> {
  if (!schema) return undefined as T;
  let value: unknown;
  try {
    value = await raw();
  } catch {
    throw new AppError(400, "BAD_REQUEST", "Malformed request body.");
  }
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    const fields = z.flattenError(parsed.error).fieldErrors as Record<string, string[]>;
    throw new AppError(422, "VALIDATION", "Please correct the highlighted fields.", fields);
  }
  return parsed.data;
}

/** Path-parameter UUID check: malformed ids are a client error (404), never a 500 and never reach a query. */
export function uuidParam(params: Params, name: string): string {
  return pathParam(z.uuid(), params, name);
}

/** Validate any path parameter with a zod schema; failure is a 404 (a malformed id can never match a record). */
export function pathParam<T>(schema: z.ZodType<T>, params: Params, name: string): T {
  const r = schema.safeParse(params[name]);
  if (!r.success) throw new AppError(404, "NOT_FOUND", "Not found.");
  return r.data;
}

function toResponse(err: unknown): NextResponse {
  if (err instanceof AppError) return errorResponse(err);
  if (err instanceof AuthUnavailableError) {
    console.error("AUTH_UNAVAILABLE:", err.message);
    return errorResponse(
      new AppError(
        503,
        "AUTH_UNAVAILABLE",
        "The service is temporarily unavailable. Please try again.",
      ),
    );
  }
  const mapped =
    typeof err === "object" && err ? mapDbError(err as { code?: string; message?: string }) : null;
  if (mapped) return errorResponse(mapped);
  // Never echo internals, request bodies or credentials.
  console.error("UNHANDLED:", err instanceof Error ? err.message : "unknown error");
  return errorResponse(new AppError(500, "INTERNAL", "Something went wrong."));
}

export type RouteConfig<B, Q> = {
  /** Permission the caller must hold (module + action). */
  permission?: { module: string; action: PermissionAction };
  /** Special actions: the caller must hold AT LEAST ONE of them (checked here; the database re-checks). */
  anyAction?: readonly string[];
  /** Restrict to holders of the protected system role. */
  superAdminOnly?: boolean;
  /** Allow users who still must change their password (change-password, me, heartbeat only). */
  allowPasswordChange?: boolean;
  body?: ZodType<B>;
  query?: ZodType<Q>;
  /**
   * Opt-in body hardening (used by the gateway callback): the body must be application/json, is read with a hard byte cap WHILE it streams, and with
   * `strictJson` a repeated top-level key is refused instead of silently keeping the last one. Other routes are unchanged.
   */
  bodyLimit?: { maxBytes: number; strictJson?: boolean };
};

/** Reads + checks a JSON body under a cap. Throws the right AppError (415 / 413 / 400). */
export async function readLimitedJson(
  req: Request,
  o: { maxBytes: number; strictJson?: boolean },
): Promise<unknown> {
  if (!isJsonContentType(req.headers))
    throw new AppError(415, "UNSUPPORTED_MEDIA_TYPE", "Unsupported content type.");
  const r = await readBoundedText(req, o.maxBytes);
  if (!r.ok)
    throw new AppError(
      r.status,
      r.code,
      r.code === "TOO_LARGE" ? "Request too large." : "Malformed request body.",
    );
  if (o.strictJson && hasDuplicateTopLevelKeys(r.text))
    throw new AppError(400, "BAD_REQUEST", "Malformed request body.");
  try {
    return JSON.parse(r.text);
  } catch {
    throw new AppError(400, "BAD_REQUEST", "Malformed request body.");
  }
}

/**
 * Protected route wrapper. Pipeline (Milestone 3 §7): same-origin → authenticated session → active user/role
 * (inside loadSession) → forced-password-change gate → module/action permission → validate input → run → map errors.
 * UI hiding is convenience; this is the authority, and the database (RLS + triggers) is the second wall.
 */
export function protectedRoute<B = undefined, Q = undefined>(
  cfg: RouteConfig<B, Q>,
  fn: (a: HandlerArgs<B, Q>) => Promise<NextResponse | unknown>,
) {
  return async (req: NextRequest, rc: RouteContext): Promise<NextResponse> => {
    try {
      assertSameOrigin(req);
      const state = await loadSession();
      if (state.status === "expired")
        throw new AppError(
          401,
          "SESSION_EXPIRED",
          "Your session has expired. Please sign in again.",
        );
      if (state.status !== "ok") throw new AppError(401, "UNAUTHENTICATED", "Please sign in.");
      const { session } = state;
      if (session.mustChangePassword && !cfg.allowPasswordChange) {
        throw new AppError(403, "PASSWORD_CHANGE_REQUIRED", "You must change your password first.");
      }
      if (cfg.superAdminOnly && !session.role.isSystem)
        throw new AppError(403, "FORBIDDEN", "You do not have permission to do that.");
      if (cfg.permission && !can(session.access, cfg.permission.module, cfg.permission.action)) {
        throw new AppError(403, "FORBIDDEN", "You do not have permission to do that.");
      }
      if (cfg.anyAction && !cfg.anyAction.some((k) => hasAction(session.access, k))) {
        throw new AppError(403, "FORBIDDEN", "You do not have permission to do that.");
      }
      const query = await parseInput(cfg.query, async () =>
        Object.fromEntries(req.nextUrl.searchParams),
      );
      const limited = cfg.bodyLimit ? await readLimitedJson(req, cfg.bodyLimit) : undefined;
      const body = await parseInput(cfg.body, async () => (cfg.bodyLimit ? limited : req.json()));
      const result = await fn({
        req,
        session,
        body: body as B,
        query: query as Q,
        params: await rc.params,
        meta: clientMeta(req.headers),
      });
      return result instanceof NextResponse ? result : json(result);
    } catch (err) {
      return toResponse(err);
    }
  };
}

/** Public route wrapper (login only): same-origin + input validation + error mapping, NO session. */
export function publicRoute<B = undefined>(
  cfg: { body?: ZodType<B> },
  fn: (a: PublicArgs<B>) => Promise<NextResponse | unknown>,
) {
  return async (req: NextRequest): Promise<NextResponse> => {
    try {
      assertSameOrigin(req);
      const body = await parseInput(cfg.body, () => req.json());
      const result = await fn({ req, body: body as B, meta: clientMeta(req.headers) });
      return result instanceof NextResponse ? result : json(result);
    } catch (err) {
      return toResponse(err);
    }
  };
}
