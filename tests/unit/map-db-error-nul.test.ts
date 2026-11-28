import { describe, expect, it } from "vitest";
import { mapDbError } from "@/server/http/errors";

describe("mapDbError: NUL / invalid-encoding input is a 422, never a 500", () => {
  for (const code of ["22P05", "22021"]) {
    it(`maps ${code} to 422 INVALID`, () => {
      const e = mapDbError({ code, message: "unsupported Unicode escape sequence" });
      expect(e?.status).toBe(422);
      expect(e?.code).toBe("INVALID");
    });
  }
});
