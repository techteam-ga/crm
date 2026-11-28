// @vitest-environment node
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { masterItemSchema, masterItemUpdateSchema, masterTypeKeySchema } from "@/lib/schemas";
import { hardenCookieOptions } from "@/server/auth/cookies";
import { InMemoryRateLimiter } from "@/server/security/rate-limit";

const root = path.resolve(import.meta.dirname, "../..");
const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => {
    const p = path.join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
const srcFiles = walk(path.join(root, "src")).filter((f) => /\.(ts|tsx)$/.test(f));
const read = (f: string) => readFileSync(f, "utf8");

describe("session cookies (token-theft hardening)", () => {
  it("forces httpOnly and sameSite=lax, and secure in production", () => {
    expect(hardenCookieOptions({ httpOnly: false, sameSite: "none" }, true)).toMatchObject({
      httpOnly: true,
      sameSite: "lax",
      secure: true,
    });
    expect(hardenCookieOptions(undefined, false)).toMatchObject({
      httpOnly: true,
      sameSite: "lax",
    });
    expect(hardenCookieOptions({ sameSite: "strict", path: "/", maxAge: 5 }, false)).toMatchObject({
      sameSite: "strict",
      path: "/",
      maxAge: 5,
      httpOnly: true,
    });
  });
});

describe("rate limiter abstraction (dev-grade, in-memory, NOT distributed — W1-14)", () => {
  it("allows up to the limit inside the window, then blocks with a retry hint", async () => {
    let t = 1_000;
    const rl = new InMemoryRateLimiter({ limit: 3, windowMs: 60_000, now: () => t });
    expect((await rl.hit("ip")).allowed).toBe(true);
    expect((await rl.hit("ip")).allowed).toBe(true);
    expect((await rl.hit("ip")).allowed).toBe(true);
    const blocked = await rl.hit("ip");
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThanOrEqual(1);
    expect((await rl.hit("other")).allowed).toBe(true); // keys are independent
    t += 61_000;
    expect((await rl.hit("ip")).allowed).toBe(true); // window slid
  });
  it("bounds memory by pruning old keys", async () => {
    const rl = new InMemoryRateLimiter({ limit: 1, windowMs: 60_000, maxKeys: 3 });
    for (let i = 0; i < 10; i++) await rl.hit(`k${i}`);
    expect((rl as unknown as { hits: Map<string, number[]> }).hits.size).toBeLessThanOrEqual(3);
  });
});

describe("service-role and server code never reach the browser", () => {
  const clientish = srcFiles.filter(
    (f) => /\/src\/(components|lib)\//.test(f) || /^\s*["']use client["']/m.test(read(f)),
  );
  it("no client-reachable file imports server modules, server-only code or the service-role key", () => {
    for (const f of clientish) {
      const s = read(f);
      expect(s, f).not.toMatch(/from\s+["']@\/server\//);
      expect(s, f).not.toMatch(/server-only/);
      expect(s, f).not.toMatch(/SERVICE_ROLE|SESSION_SECRET/);
    }
  });
  it("secrets are read from process.env only in the server env module, and named only by server-side code", () => {
    const readers = srcFiles
      .filter((f) => /process\.env\.(SUPABASE_SERVICE_ROLE_KEY|SESSION_SECRET)/.test(read(f)))
      .map((f) => path.relative(root, f));
    expect(readers).toEqual(["src/server/env.ts"]);
    for (const f of srcFiles.filter((f) =>
      /SUPABASE_SERVICE_ROLE_KEY|SESSION_SECRET/.test(read(f)),
    )) {
      expect(path.relative(root, f), "secret named outside server-side code").toMatch(
        /^src\/(server\/|proxy\.ts|app\/api\/)/,
      );
    }
  });
  it("no NEXT_PUBLIC variable carries a secret", () => {
    for (const f of [...srcFiles, path.join(root, ".env.example")])
      expect(read(f), f).not.toMatch(/NEXT_PUBLIC_[A-Z_]*(SERVICE|SECRET|PASSWORD)/);
  });
  it("every module importing the admin client is server-side", () => {
    for (const f of srcFiles.filter(
      (f) => /admin-client/.test(read(f)) && !f.endsWith("admin-client.ts"),
    )) {
      expect(f, "admin client importer must live under src/server or src/proxy.ts").toMatch(
        /\/src\/(server\/|proxy\.ts)/,
      );
    }
  });
});

describe("no unsafe rendering or SQL string-building in app code", () => {
  it("never uses dangerouslySetInnerHTML / innerHTML / eval / new Function", () => {
    for (const f of srcFiles)
      expect(read(f), f).not.toMatch(
        /dangerouslySetInnerHTML|\.innerHTML\s*=|\beval\(|new Function\(/,
      );
  });
  it("the only database access is supabase-js query builders and named RPCs (no raw SQL strings)", () => {
    for (const f of srcFiles)
      expect(read(f), f).not.toMatch(
        /\b(select|insert into|update|delete from)\b[^;\n]{0,40}\$\{/i,
      );
  });
});

describe("dev/QA routes cannot ship in production", () => {
  afterEach(() => vi.unstubAllEnvs());
  it("/dev-preview/* and /design-system call notFound() when NODE_ENV=production", async () => {
    // Import first (the JSX runtime is chosen at import time), then flip the environment for the call.
    const preview = (await import("@/app/dev-preview/[screen]/page")).default;
    const layout = (await import("@/app/design-system/layout")).default;
    vi.stubEnv("NODE_ENV", "production");
    await expect(
      preview({ params: Promise.resolve({ screen: "users" }) } as never),
    ).rejects.toMatchObject({ digest: expect.stringContaining("404") });
    expect(() => layout({ children: null } as never)).toThrow();
  });
  it("the proxy exposes them only outside production and fails closed otherwise", async () => {
    const { proxy } = await import("@/proxy");
    const req = (p: string) => new NextRequest(`http://localhost:3000${p}`);
    vi.stubEnv("NODE_ENV", "development");
    expect((await proxy(req("/dev-preview/users"))).headers.get("x-middleware-next")).toBe("1");
    expect((await proxy(req("/login"))).headers.get("x-middleware-next")).toBe("1");
    vi.stubEnv("NODE_ENV", "production");
    const prod = await proxy(req("/dev-preview/users"));
    expect(prod.headers.get("x-middleware-next")).not.toBe("1"); // not passed through unauthenticated
    const api = await proxy(req("/api/v1/users"));
    expect([401, 503]).toContain(api.status);
  });
});

describe("production response headers", () => {
  it("next.config adds clickjacking / sniffing / referrer / transport hardening in production only", async () => {
    vi.resetModules();
    vi.stubEnv("NODE_ENV", "production");
    const prod = (await import("../../next.config")).default;
    const headers = await prod.headers!();
    const keys = headers[0].headers.map((h) => h.key);
    expect(keys).toEqual(
      expect.arrayContaining([
        "X-Content-Type-Options",
        "X-Frame-Options",
        "Referrer-Policy",
        "Strict-Transport-Security",
        "Permissions-Policy",
      ]),
    );
    vi.resetModules();
    vi.stubEnv("NODE_ENV", "development");
    expect(await (await import("../../next.config")).default.headers!()).toEqual([]);
  });
});

describe("mass-assignment / input hardening for masters", () => {
  it("accepts only the allow-listed fields and bounds", () => {
    expect(
      masterItemSchema.parse({
        label: " Cash ",
        code: "C",
        sortOrder: 2,
        is_active: false,
        master_type: "x",
        id: "y",
      }),
    ).toEqual({ label: "Cash", code: "C", sortOrder: 2 });
    expect(masterItemUpdateSchema.parse({ isActive: false, master_type: "other" })).toEqual({
      isActive: false,
    });
    expect(masterItemSchema.safeParse({ label: "" }).success).toBe(false);
    expect(masterItemSchema.safeParse({ label: "x".repeat(81) }).success).toBe(false);
    expect(masterItemSchema.safeParse({ label: "a", sortOrder: -1 }).success).toBe(false);
    expect(masterItemUpdateSchema.safeParse({}).success).toBe(false);
  });
  it("rejects hostile list keys before they reach a query", () => {
    for (const bad of ["../x", "a b", "A", "x;drop", "", "1abc"])
      expect(masterTypeKeySchema.safeParse(bad).success).toBe(false);
    expect(masterTypeKeySchema.safeParse("customer_source").success).toBe(true);
  });
});

describe("login route throttle (development defence only)", () => {
  it("answers 429 with Retry-After after the configured number of attempts from one address, revealing nothing about accounts", async () => {
    vi.resetModules();
    vi.stubEnv("LOGIN_RATE_LIMIT_MAX", "2");
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { POST } = await import("@/app/api/v1/auth/login/route");
    const call = (userId: string) =>
      POST(
        new NextRequest("http://localhost:3000/api/v1/auth/login", {
          method: "POST",
          headers: {
            host: "localhost:3000",
            origin: "http://localhost:3000",
            "content-type": "application/json",
            "x-forwarded-for": "203.0.113.50",
          },
          body: JSON.stringify({ userId, password: "whatever1" }),
        }),
      );
    const first = await call("a.user"); // outside a request scope the deps cannot be built -> 500/503, but it counts as an attempt
    expect([500, 503]).toContain(first.status);
    await call("b.user");
    const limited = await call("c.user");
    expect(limited.status).toBe(429);
    expect(limited.headers.get("retry-after")).toMatch(/^\d+$/);
    const body = await limited.json();
    expect(body.error.code).toBe("RATE_LIMITED");
    expect(JSON.stringify(body)).not.toMatch(/c\.user|locked|exists|inactive/i); // keyed by address only
    vi.unstubAllEnvs();
  });
});
