import { citext } from "@electric-sql/pglite/contrib/citext";
import { PGlite, type Transaction } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../..");
const read = (p: string) => readFileSync(path.join(root, p), "utf8");

export const migrationFiles = () =>
  readdirSync(path.join(root, "supabase/migrations"))
    .filter((f) => f.endsWith(".sql"))
    .sort();

export const seedSql = () => read("supabase/seed.sql");

/** Fresh in-memory Postgres: test shim -> every migration in order -> reference seed. */
export async function freshDb() {
  const db = new PGlite({ extensions: { citext } });
  await db.exec(read("tests/db/supabase-shim.sql"));
  for (const f of migrationFiles()) await db.exec(read(`supabase/migrations/${f}`));
  await db.exec(seedSql());
  return db;
}

export type DbRole = "authenticated" | "anon" | "service_role";
type Q = (
  sql: string,
  params?: unknown[],
) => Promise<{ rows: Record<string, unknown>[]; affectedRows?: number }>;

class Rollback extends Error {}

/**
 * Runs `fn` inside a transaction as the given Postgres role with the given JWT subject
 * (what PostgREST does per request), then ROLLS BACK so tests don't leak state.
 * Pass { commit: true } to persist (used only to arrange multi-step scenarios).
 */
export async function withRole<T>(
  db: PGlite,
  role: DbRole,
  sub: string | null,
  fn: (q: Q) => Promise<T>,
  opts: { commit?: boolean } = {},
): Promise<T> {
  let out!: T;
  try {
    await db.transaction(async (tx: Transaction) => {
      await tx.exec(`set local role ${role}; set local search_path = public, extensions;`);
      if (sub) await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [sub]);
      out = await fn((sql, params) => tx.query(sql, params) as ReturnType<Q>);
      if (!opts.commit) throw new Rollback();
    });
  } catch (e) {
    if (!(e instanceof Rollback)) throw e;
  }
  return out;
}

export const asUser = <T>(
  db: PGlite,
  sub: string,
  fn: (q: Q) => Promise<T>,
  opts?: { commit?: boolean },
) => withRole(db, "authenticated", sub, fn, opts);

/** Arrange helper: creates auth.users + public.users as the (superuser) test owner. */
export async function createUser(
  db: PGlite,
  opts: {
    userId: string;
    role: string;
    status?: "active" | "inactive";
    lockedUntil?: string;
    name?: string;
  },
) {
  const au = await db.query<{ id: string }>(
    "insert into auth.users (email) values ($1) returning id",
    [`${opts.userId}@users.signature.invalid`],
  );
  const id = au.rows[0].id;
  await db.query(
    `insert into public.users (id, user_id, full_name, role_id, status, locked_until)
     values ($1, $2, $3, (select id from public.roles where name = $4), $5, $6)`,
    [
      id,
      opts.userId,
      opts.name ?? opts.userId,
      opts.role,
      opts.status ?? "active",
      opts.lockedUntil ?? null,
    ],
  );
  return id;
}

export async function expectDbError(p: Promise<unknown>, pattern: RegExp) {
  let err: unknown;
  try {
    await p;
  } catch (e) {
    err = e;
  }
  if (!err)
    throw new Error(`Expected a database error matching ${pattern}, but the statement succeeded`);
  const msg = err instanceof Error ? err.message : String(err);
  if (!pattern.test(msg)) throw new Error(`Database error did not match ${pattern}: ${msg}`);
}

export const ROLE_NAMES = [
  "Super Admin",
  "Management",
  "Accounts",
  "Sales Admin",
  "Property Advisor",
  "Customer",
  "Investor",
] as const;
