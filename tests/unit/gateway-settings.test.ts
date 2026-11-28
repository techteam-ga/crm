// @vitest-environment node
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { gatewaySettingsSchema } from "@/lib/schemas";
import { TEST_CONNECTION_NOTE } from "@/lib/gateway-settings";
import {
  GATEWAY_ENV,
  gatewayConfiguration,
  RAZORPAY_ADAPTER_AVAILABLE,
} from "@/server/gateway/configuration";
import { readGatewaySettings, saveGatewaySettings } from "@/server/services/gateway-settings";

/** Settings > Payment Gateway (PGW-006 foundation) — pure logic and static guarantees. No database, no network, no real credential. */
const root = path.resolve(import.meta.dirname, "../..");
const read = (p: string) => readFileSync(path.join(root, p), "utf8");
const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
const SECRETS = {
  [GATEWAY_ENV.keyId]: "KEYID-VALUE-12345",
  [GATEWAY_ENV.keySecret]: "KEYSECRET-VALUE-67890",
  [GATEWAY_ENV.webhookSecret]: "WHSECRET-VALUE-abcde",
};

describe("configuration detection (booleans only, existing env names)", () => {
  it("uses the names already reserved in .env.example (nothing invented)", () => {
    const example = read(".env.example");
    for (const name of Object.values(GATEWAY_ENV)) expect(example, name).toContain(name);
  });
  it("nothing configured -> adapter none, test and live both NOT configured", () => {
    expect(gatewayConfiguration({})).toMatchObject({
      adapter: "none",
      test: { configured: false },
      live: { configured: false },
    });
  });
  it("the FAKE adapter is a TEST-only configuration and is refused in production", () => {
    expect(
      gatewayConfiguration({ PAYMENT_GATEWAY_ADAPTER: "fake", NODE_ENV: "development" }),
    ).toMatchObject({ adapter: "fake", test: { configured: true }, live: { configured: false } });
    expect(
      gatewayConfiguration({ PAYMENT_GATEWAY_ADAPTER: "fake", NODE_ENV: "production" }),
    ).toMatchObject({ adapter: "none", test: { configured: false }, live: { configured: false } });
  });
  it("Razorpay selected: missing / blank credentials -> not configured", () => {
    for (const env of [
      {},
      { ...SECRETS, [GATEWAY_ENV.keySecret]: undefined },
      { ...SECRETS, [GATEWAY_ENV.webhookSecret]: "   " },
      { ...SECRETS, [GATEWAY_ENV.keyId]: "" },
    ])
      expect(gatewayConfiguration({ PAYMENT_GATEWAY_ADAPTER: "razorpay", ...env })).toMatchObject({
        adapter: "razorpay",
        test: { configured: false },
        live: { configured: false },
      });
  });
  it("even with every credential present, nothing is 'configured' while the real adapter does not exist (3E-E)", () => {
    expect(RAZORPAY_ADAPTER_AVAILABLE).toBe(false);
    expect(gatewayConfiguration({ PAYMENT_GATEWAY_ADAPTER: "razorpay", ...SECRETS })).toMatchObject(
      {
        adapter: "razorpay",
        test: { configured: false },
        live: { configured: false },
        adapterAvailable: false,
      },
    );
  });
  it("credentials without selecting the adapter do nothing", () => {
    expect(gatewayConfiguration({ ...SECRETS })).toMatchObject({
      adapter: "none",
      test: { configured: false },
      live: { configured: false },
    });
  });
  it("the result contains booleans and an adapter label only: no credential value (or any part of one) ever appears", () => {
    const out = JSON.stringify(
      gatewayConfiguration({ PAYMENT_GATEWAY_ADAPTER: "razorpay", ...SECRETS }),
    );
    for (const v of Object.values(SECRETS)) expect(out).not.toContain(v);
    expect(out).not.toMatch(/VALUE/);
    const c = gatewayConfiguration({ PAYMENT_GATEWAY_ADAPTER: "razorpay", ...SECRETS });
    expect(Object.keys(c).sort()).toEqual(["adapter", "adapterAvailable", "live", "test"]);
    expect(typeof c.test.configured).toBe("boolean");
    expect(typeof c.live.configured).toBe("boolean");
  });
});

describe("service: live-mode safety, secrets, no external call", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });
  const fakeDb = (settings = { enabled: false, mode: "test" }) => {
    const calls: { fn: string; args: Record<string, unknown> }[] = [];
    const db = {
      rpc: async (fn: string, args: Record<string, unknown> = {}) => {
        calls.push({ fn, args });
        return { data: fn === "rpc_gateway_settings" ? settings : { changed: true }, error: null };
      },
    };
    return { db: db as never, calls };
  };
  it("enabling LIVE without the live configuration is refused BEFORE the database is called, with a clear error", async () => {
    const { db, calls } = fakeDb();
    await expect(saveGatewaySettings(db, { enabled: true, mode: "live" })).rejects.toMatchObject({
      status: 409,
    });
    await expect(saveGatewaySettings(db, { enabled: true, mode: "live" })).rejects.toThrow(
      /live configuration is not present on the server/,
    );
    expect(calls).toEqual([]);
  });
  it("test mode and 'live while disabled' are passed to the database with the server's live-configuration assertion (false here)", async () => {
    const { db, calls } = fakeDb();
    await saveGatewaySettings(db, { enabled: true, mode: "test" });
    await saveGatewaySettings(db, { enabled: false, mode: "live" });
    const updates = calls.filter((c) => c.fn === "rpc_update_gateway_settings");
    expect(updates.map((u) => u.args)).toEqual([
      { p_enabled: true, p_mode: "test", p_live_configuration_present: false },
      { p_enabled: false, p_mode: "live", p_live_configuration_present: false },
    ]);
  });
  it("the settings view never contains a credential even when the environment holds them (env status is masked set / not set), and Test Connection is offered (G15)", async () => {
    for (const [k, v] of Object.entries(SECRETS)) vi.stubEnv(k, v);
    vi.stubEnv("PAYMENT_GATEWAY_ADAPTER", "razorpay");
    const { db } = fakeDb({ enabled: true, mode: "live" });
    const view = await readGatewaySettings(db);
    const out = JSON.stringify(view);
    for (const v of Object.values(SECRETS)) expect(out).not.toContain(v);
    expect(view.env.map((e) => [e.name, e.set])).toEqual([
      [GATEWAY_ENV.adapter, true],
      [GATEWAY_ENV.keyId, true],
      [GATEWAY_ENV.keySecret, true],
      [GATEWAY_ENV.webhookSecret, true],
    ]);
    expect(view.env.filter((e) => e.secret).every((e) => e.value === undefined)).toBe(true);
    expect(view).toMatchObject({
      enabled: true,
      mode: "live",
      testConnection: { available: true, reason: TEST_CONNECTION_NOTE },
    });
  });
  it("makes no external call: no fetch, no network client and no Razorpay import in the configuration / service / route / UI", () => {
    const files = [
      "src/server/gateway/configuration.ts",
      "src/server/services/gateway-settings.ts",
      "src/app/api/v1/settings/gateway/route.ts",
      "src/components/features/gateway/gateway-settings.tsx",
      "src/lib/gateway-settings.ts",
    ];
    for (const f of files) {
      const s = strip(read(f));
      expect(s, f).not.toMatch(
        /\bfetch\(|axios|XMLHttpRequest|node:https?|razorpay\.com|require\(["']razorpay/i,
      );
    }
  });
});

describe("request schema and API gate", () => {
  it("accepts only the flag and the mode; credential-like fields are stripped, an unknown mode is refused", () => {
    expect(gatewaySettingsSchema.safeParse({ enabled: true, mode: "test" }).success).toBe(true);
    expect(gatewaySettingsSchema.safeParse({ enabled: true, mode: "sandbox" }).success).toBe(false);
    expect(gatewaySettingsSchema.safeParse({ enabled: "yes", mode: "test" }).success).toBe(false);
    expect(gatewaySettingsSchema.safeParse({ mode: "test" }).success).toBe(false);
    const parsed = gatewaySettingsSchema.parse({
      enabled: false,
      mode: "live",
      keyId: "x",
      keySecret: "y",
      webhookSecret: "z",
    });
    expect(Object.keys(parsed).sort()).toEqual(["enabled", "mode"]);
  });
  it("the route needs settings_gateway view (GET) / edit (PUT); there is no generic settings editor and no POST / DELETE / PATCH", () => {
    const s = strip(read("src/app/api/v1/settings/gateway/route.ts"));
    expect(s).toMatch(
      /GET = protectedRoute\(\s*\{ permission: \{ module: "settings_gateway", action: "view" \}/,
    );
    expect(s).toMatch(
      /PUT = protectedRoute\(\s*\{ permission: \{ module: "settings_gateway", action: "edit" \}/,
    );
    expect(s).not.toMatch(/export (async )?(const|function) (POST|PATCH|DELETE)/);
    expect(s).not.toContain("superAdminOnly");
  });
  it("the page needs the same permission and passes canEdit from it", () => {
    const s = read("src/app/(app)/settings/gateway/page.tsx");
    expect(s).toContain('requirePageSession({ module: "settings_gateway" })');
    expect(s).toContain('can(session.access, "settings_gateway", "edit")');
  });
  it("no role name is hard-coded in the feature", () => {
    const code = [
      "src/server/services/gateway-settings.ts",
      "src/app/api/v1/settings/gateway/route.ts",
      "src/components/features/gateway/gateway-settings.tsx",
      "src/app/(app)/settings/gateway/page.tsx",
    ]
      .map((f) => strip(read(f)))
      .join("\n");
    expect(code).not.toMatch(
      /["'](Super Admin|Accounts|Management|Sales Admin|Property Advisor)["']/,
    );
  });
});

describe("UI source guarantees", () => {
  const ui = read("src/components/features/gateway/gateway-settings.tsx");
  it("has NO field to type a credential: no text / password / textarea input, and no secret-like label", () => {
    expect(ui).not.toMatch(/type="(text|password|email|url)"|<textarea|<Input\b/);
    expect(strip(ui)).not.toMatch(/Key ID|Key Secret|Secret key|API key|Webhook secret/i);
  });
  it("Test Connection is a working control (no longer permanently disabled): it posts to the audited self-check route and renders the result", () => {
    expect(ui).not.toMatch(/<Button variant="outline" disabled data-testid="gw-test-connection"/);
    expect(ui).toContain('"/settings/gateway/test"');
    expect(ui).toContain('data-testid="gw-test-connection"');
    expect(TEST_CONNECTION_NOTE).toMatch(/No request is sent to Razorpay/);
  });
  it("lives in the Administration nav for the admin panel only, behind settings_gateway", () => {
    const nav = read("src/lib/nav.ts");
    expect(nav).toMatch(
      /key: "gateway"[\s\S]*?href: "\/settings\/gateway"[\s\S]*?panels: \["admin"\][\s\S]*?module: "settings_gateway"/,
    );
  });
  it("the page, route and component files exist", () => {
    for (const f of [
      "src/app/(app)/settings/gateway/page.tsx",
      "src/app/api/v1/settings/gateway/route.ts",
      "src/components/features/gateway/gateway-settings.tsx",
      "supabase/migrations/20270110100000_gateway_settings.sql",
    ])
      expect(existsSync(path.join(root, f)), f).toBe(true);
  });
  it("the migration adds one module row and two functions only: no settings row, no table, no ledger / payment / receipt statement", () => {
    const mig = strip(
      read("supabase/migrations/20270110100000_gateway_settings.sql").replace(/--.*$/gm, ""),
    );
    expect(mig).not.toMatch(
      /create table|insert into public\.settings|insert into public\.(payments|ledger_entries|receipts|role_permissions)/i,
    );
    expect(mig.match(/create function/g)?.length).toBe(2);
  });
});
