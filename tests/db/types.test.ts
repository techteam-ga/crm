// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { generate, typesPath } from "../../scripts/gen-db-types.mjs";

describe("generated database types", () => {
  it("src/types/database.types.ts matches the current migrations (run `npm run db:types:offline`)", async () => {
    const expected: string = await generate();
    expect(readFileSync(typesPath as string, "utf8")).toBe(expected);
  });
});
