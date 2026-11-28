import { afterEach, describe, expect, it, vi } from "vitest";
import { getPublicEnv } from "@/lib/env";

describe("getPublicEnv", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("throws when required public variables are missing", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    expect(() => getPublicEnv()).toThrow();
  });
  it("parses valid values", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon");
    expect(getPublicEnv().NEXT_PUBLIC_SUPABASE_URL).toContain("54321");
  });
});
