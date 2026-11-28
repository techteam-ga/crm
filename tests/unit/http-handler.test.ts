// @vitest-environment node
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { buildAccess } from "@/lib/permissions";
import { AuthUnavailableError } from "@/server/auth/ports";
import type { SessionState } from "@/server/auth/session";
import { AppError, mapDbError } from "@/server/http/errors";
import { protectedRoute, publicRoute } from "@/server/http/handler";

const state = vi.hoisted(() => ({ current: { status: "anonymous" } as unknown }));
vi.mock("@/server/auth/session", () => ({ loadSession: async () => state.current }));

const session = (
  over: {
    isSystem?: boolean;
    mustChange?: boolean;
    grants?: Parameters<typeof buildAccess>[1];
    actions?: string[];
  } = {},
): SessionState => ({
  status: "ok",
  session: {
    authUserId: "11111111-1111-4111-8111-111111111111",
    userId: "tester.one",
    fullName: "Tester One",
    role: { id: "r", name: "Some Role", panel: "admin", isSystem: over.isSystem ?? false },
    mustChangePassword: over.mustChange ?? false,
    access: buildAccess(over.isSystem ?? false, over.grants ?? [], over.actions ?? []),
    timeoutMinutes: 30,
    db: {} as never,
  },
});
const grant = (m: string, v = true, a = false, e = false, d = false) => ({
  module_key: m,
  can_view: v,
  can_add: a,
  can_edit: e,
  can_delete: d,
  data_scope: "all",
});

const req = (
  method = "GET",
  init: { body?: unknown; headers?: Record<string, string>; url?: string } = {},
) =>
  new NextRequest(init.url ?? "http://localhost:3000/api/v1/test", {
    method,
    headers: {
      host: "localhost:3000",
      origin: "http://localhost:3000",
      "content-type": "application/json",
      ...init.headers,
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
const ctx = { params: Promise.resolve({}) };

beforeEach(() => {
  state.current = { status: "anonymous" };
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

describe("protected API pipeline (Milestone 3 §7)", () => {
  it("rejects requests without a session (401) and never runs the handler", async () => {
    const fn = vi.fn();
    const res = await protectedRoute({}, fn)(req(), ctx);
    expect(res.status).toBe(401);
    expect((await res.json()).error.code).toBe("UNAUTHENTICATED");
    expect(fn).not.toHaveBeenCalled();
  });

  it("reports an expired session distinctly, and treats an unavailable (inactive) account as unauthenticated", async () => {
    state.current = { status: "expired" };
    expect((await (await protectedRoute({}, vi.fn())(req(), ctx)).json()).error.code).toBe(
      "SESSION_EXPIRED",
    );
    state.current = { status: "unavailable" };
    const res = await protectedRoute({}, vi.fn())(req(), ctx);
    expect(res.status).toBe(401);
    expect((await res.json()).error.code).toBe("UNAUTHENTICATED");
  });

  it("blocks users who must change their password, except on routes that allow it", async () => {
    state.current = session({ mustChange: true });
    const blocked = await protectedRoute({}, async () => ({ ok: 1 }))(req(), ctx);
    expect(blocked.status).toBe(403);
    expect((await blocked.json()).error.code).toBe("PASSWORD_CHANGE_REQUIRED");
    const allowed = await protectedRoute({ allowPasswordChange: true }, async () => ({ ok: 1 }))(
      req(),
      ctx,
    );
    expect(allowed.status).toBe(200);
  });

  it("enforces module + action permission on the server (403, handler not run)", async () => {
    state.current = session({ grants: [grant("settings_users", true, false)] });
    const fn = vi.fn(async () => ({ ok: true }));
    const view = await protectedRoute(
      { permission: { module: "settings_users", action: "view" } },
      fn,
    )(req(), ctx);
    expect(view.status).toBe(200);
    const add = await protectedRoute(
      { permission: { module: "settings_users", action: "add" } },
      fn,
    )(req("POST", { body: {} }), ctx);
    expect(add.status).toBe(403);
    const other = await protectedRoute({ permission: { module: "masters", action: "view" } }, fn)(
      req(),
      ctx,
    );
    expect(other.status).toBe(403);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("the system role passes every permission check; superAdminOnly rejects everyone else", async () => {
    state.current = session({ isSystem: true });
    expect(
      (
        await protectedRoute(
          { permission: { module: "anything", action: "delete" } },
          async () => 1,
        )(req("DELETE"), ctx)
      ).status,
    ).toBe(200);
    expect(
      (
        await protectedRoute({ superAdminOnly: true }, async () => 1)(
          req("POST", { body: {} }),
          ctx,
        )
      ).status,
    ).toBe(200);
    state.current = session({ grants: [grant("settings_users", true, true, true, true)] });
    const res = await protectedRoute({ superAdminOnly: true }, vi.fn())(
      req("POST", { body: {} }),
      ctx,
    );
    expect(res.status).toBe(403);
  });

  it("validates bodies and queries server-side with field errors (422), and rejects malformed JSON (400)", async () => {
    state.current = session({ isSystem: true });
    const route = protectedRoute(
      { body: z.object({ name: z.string().min(2) }) },
      async ({ body }) => ({ name: body.name }),
    );
    const bad = await route(req("POST", { body: { name: "x" } }), ctx);
    expect(bad.status).toBe(422);
    expect((await bad.json()).error.fields.name).toBeDefined();
    const malformed = await route(
      new NextRequest("http://localhost:3000/api/v1/test", {
        method: "POST",
        headers: { host: "localhost:3000", origin: "http://localhost:3000" },
        body: "{nope",
      }),
      ctx,
    );
    expect(malformed.status).toBe(400);
    expect((await route(req("POST", { body: { name: "ok" } }), ctx)).status).toBe(200);
    const qroute = protectedRoute(
      { query: z.object({ page: z.coerce.number().int().min(1) }) },
      async ({ query }) => query,
    );
    expect(
      (await qroute(req("GET", { url: "http://localhost:3000/api/v1/test?page=0" }), ctx)).status,
    ).toBe(422);
  });

  it("returns { data } with Cache-Control: no-store", async () => {
    state.current = session({ isSystem: true });
    const res = await protectedRoute({}, async () => ({ hello: "world" }))(req(), ctx);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ data: { hello: "world" } });
  });

  it("refuses cross-origin mutations (CSRF) but allows same-origin and safe methods", async () => {
    state.current = session({ isSystem: true });
    const route = protectedRoute({}, async () => 1);
    expect(
      (await route(req("POST", { headers: { origin: "https://evil.example" }, body: {} }), ctx))
        .status,
    ).toBe(403);
    expect(
      (await route(req("POST", { headers: { origin: "not a url" }, body: {} }), ctx)).status,
    ).toBe(403);
    expect(
      (
        await route(
          new NextRequest("http://localhost:3000/api/v1/test", {
            method: "POST",
            headers: { host: "localhost:3000", "sec-fetch-site": "cross-site" },
          }),
          ctx,
        )
      ).status,
    ).toBe(403);
    expect((await route(req("POST", { body: {} }), ctx)).status).toBe(200);
    expect(
      (await route(req("GET", { headers: { origin: "https://evil.example" } }), ctx)).status,
    ).toBe(200);
  });

  it("maps our SQL errors to safe HTTP responses and never leaks internals or request secrets", async () => {
    state.current = session({ isSystem: true });
    const throwing = (e: unknown) =>
      protectedRoute({ body: z.object({ password: z.string() }) }, async () => {
        throw e;
      });
    const body = { password: "Sup3rSecret-pw" };
    const cases: [unknown, number, string][] = [
      [
        { message: "SIGNATURE_FORBIDDEN: you cannot grant permissions you do not hold" },
        403,
        "FORBIDDEN",
      ],
      [
        {
          message: "SIGNATURE_LAST_SUPER_ADMIN: the last active Super Admin cannot be deactivated",
        },
        409,
        "LAST_SUPER_ADMIN",
      ],
      [{ message: "SIGNATURE_INVALID: nope" }, 422, "INVALID"],
      [{ message: "SIGNATURE_NOT_FOUND: gone" }, 404, "NOT_FOUND"],
      [
        { code: "42501", message: 'new row violates row-level security policy for table "roles"' },
        403,
        "FORBIDDEN",
      ],
      [
        {
          code: "23505",
          message: 'duplicate key value violates unique constraint "users_user_id_key"',
        },
        409,
        "ALREADY_EXISTS",
      ],
      [new AppError(404, "NOT_FOUND", "Nope"), 404, "NOT_FOUND"],
      [new AuthUnavailableError("GoTrue exploded with internal details"), 503, "AUTH_UNAVAILABLE"],
      [new Error("connect ECONNREFUSED 10.1.2.3:5432 password=Sup3rSecret-pw"), 500, "INTERNAL"],
    ];
    for (const [err, status, code] of cases) {
      const res = await throwing(err)(req("POST", { body }), ctx);
      const text = await res.text();
      expect(res.status).toBe(status);
      expect(JSON.parse(text).error.code).toBe(code);
      expect(text).not.toMatch(
        /ECONNREFUSED|Sup3rSecret|internal details|users_user_id_key|row-level/,
      );
    }
  });

  it("does not echo request bodies in server logs (no password logging)", async () => {
    state.current = session({ isSystem: true });
    await protectedRoute({ body: z.object({ password: z.string() }) }, async () => {
      throw new Error("boom");
    })(req("POST", { body: { password: "Sup3rSecret-pw" } }), ctx);
    expect(JSON.stringify((console.error as ReturnType<typeof vi.fn>).mock.calls)).not.toContain(
      "Sup3rSecret-pw",
    );
  });
});

describe("public route wrapper (login only)", () => {
  it("needs no session but still validates input and enforces same-origin", async () => {
    const route = publicRoute({ body: z.object({ a: z.string() }) }, async ({ body }) => ({
      a: body.a,
    }));
    expect((await route(req("POST", { body: { a: "x" } }))).status).toBe(200);
    expect((await route(req("POST", { body: { a: 1 } }))).status).toBe(422);
    expect(
      (await route(req("POST", { headers: { origin: "https://evil.example" }, body: { a: "x" } })))
        .status,
    ).toBe(403);
  });
});

describe("database error mapping", () => {
  it("returns null for unknown errors so callers can answer generically", () => {
    expect(mapDbError({ message: "something odd" })).toBeNull();
    expect(mapDbError({ code: "22023", message: "bad" })?.status).toBe(422);
    expect(mapDbError({ code: "23503", message: "fk" })?.code).toBe("IN_USE");
  });
});
