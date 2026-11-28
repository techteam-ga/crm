// Generates src/types/database.types.ts from the migrations WITHOUT Docker, by applying them to an
// in-process Postgres (PGlite) with the test-only Supabase shim and running the same generator the
// Supabase CLI uses (@supabase/postgrest-typegen). When Docker is available, the canonical command is
//   npm run db:types      (supabase gen types typescript --local)
// Both should produce equivalent output; the freshness test (tests/db/types.test.ts) guards drift.
import { PGlite } from "@electric-sql/pglite";
import { citext } from "@electric-sql/pglite/contrib/citext";
import { generateTypescript, introspect, sortGeneratorMetadata } from "@supabase/postgrest-typegen";
import * as prettier from "prettier";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const typesPath = path.join(root, "src/types/database.types.ts");

const HEADER = `// GENERATED FILE — do not edit by hand.
// Source: supabase/migrations/*.sql. Regenerate with \`npm run db:types:offline\` (no Docker needed)
// or \`npm run db:types\` (local Supabase stack). A test fails if this file is out of date.
`;

export async function generate() {
  const db = new PGlite({ extensions: { citext } });
  try {
    await db.exec(readFileSync(path.join(root, "tests/db/supabase-shim.sql"), "utf8"));
    const dir = path.join(root, "supabase/migrations");
    for (const f of readdirSync(dir)
      .filter((f) => f.endsWith(".sql"))
      .sort()) {
      await db.exec(readFileSync(path.join(dir, f), "utf8"));
    }
    const meta = await introspect(
      { query: async (sql) => ({ rows: (await db.query(sql)).rows }) },
      { includedSchemas: ["public"] },
    );
    const out = await generateTypescript(sortGeneratorMetadata(meta), {
      includedSchemas: ["public"],
      postgrestVersion: "14",
      // The default formatter (oxfmt) is an optional peer; use the project's Prettier config instead.
      format: async (code) =>
        prettier.format(code, {
          ...(await prettier.resolveConfig(typesPath)),
          parser: "typescript",
        }),
    });
    return HEADER + out;
  } finally {
    await db.close();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  writeFileSync(typesPath, await generate());
  console.log(`Wrote ${path.relative(root, typesPath)}`);
}
