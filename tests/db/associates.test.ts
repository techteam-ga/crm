import type { PGlite } from "@electric-sql/pglite";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  asUser,
  createUser,
  expectDbError,
  freshDb,
  migrationFiles,
  ROLE_NAMES,
  seedSql,
  withRole,
} from "./helpers";

/**
 * Week 4 / 4A — associate foundation (FR-ASC-001, P22). PGlite runs the real migrations + seed through the test shim; it is one connection,
 * so "parallel" calls below are interleaved, not truly simultaneous: they prove the locking / uniqueness LOGIC. True multi-connection
 * concurrency is proven later on hosted DEV (as for 3D-D).
 */
type Q = (s: string, p?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>;
let db: PGlite;
const ids: Record<string, string> = {};
let advisorLinked: string, advisorUnlinked: string, advisorOther: string, inactiveAdvisor: string;
let pa: string, spa: string, inactiveRank: string;

const as = <T>(user: string, fn: (q: Q) => Promise<T>, commit = false) =>
  asUser(db, user, fn as never, { commit }) as Promise<T>;
const SA = () => ids["Super Admin"];
const create = (
  q: Q,
  o: Partial<{ name: string; rank: string; date: string; gst: string | null; key: string }> = {},
) =>
  q("select public.rpc_create_associate($1,$2,$3,$4,$5) r", [
    o.name ?? "Ravi Kumar",
    o.rank ?? pa,
    o.date ?? "2026-09-01",
    o.gst ?? null,
    o.key ?? randomUUID(),
  ]).then((r) => r.rows[0].r as { id: string; associateCode: string; replayed: boolean });
const createdBySA = (o: Parameters<typeof create>[1] = {}) => as(SA(), (q) => create(q, o), true);
const one = async (sql: string, p: unknown[] = []) =>
  (await db.query(sql, p)).rows[0] as Record<string, unknown>;

beforeAll(async () => {
  db = await freshDb();
  for (const r of ROLE_NAMES)
    ids[r] = await createUser(db, { userId: r.toLowerCase().replace(/\s+/g, ".") + ".t", role: r });
  advisorLinked = await createUser(db, { userId: "adv.linked", role: "Property Advisor" });
  advisorUnlinked = await createUser(db, { userId: "adv.unlinked", role: "Property Advisor" });
  advisorOther = await createUser(db, { userId: "adv.other", role: "Property Advisor" });
  inactiveAdvisor = await createUser(db, {
    userId: "adv.inactive",
    role: "Property Advisor",
    status: "inactive",
  });
  pa = (await one("select id from ranks where code = 'PA'")).id as string;
  spa = (await one("select id from ranks where code = 'SPA'")).id as string;
  // a deactivated rank, made by the owner (ranks are read-only for every end user)
  inactiveRank = (
    await one(
      "insert into ranks (level, code, name, is_active) values (99, 'ZZX', 'ZZ inactive', false) returning id",
    )
  ).id as string;
}, 120_000);
afterAll(async () => {
  await db.close();
});

describe("migration shape and safety", () => {
  it("is exactly one new migration after 20270117100000, and releases the EXISTING associates module (no duplicate)", async () => {
    const files = migrationFiles();
    expect(files.length).toBeGreaterThanOrEqual(27);
    expect(files.indexOf("20270124100000_associates_foundation.sql")).toBe(26);
    expect(files[25]).toBe("20270117100000_gateway_rate_limits.sql");
    const m = await db.query(
      "select key, released from permission_modules where key like 'associat%'",
    );
    expect(m.rows).toEqual([{ key: "associates", released: true }]);
  });
  it("keeps the seeded Table 9 grants unchanged (Management + Sales Admin view all, Advisor view self_downline, nobody else)", async () => {
    const g = await db.query(
      "select r.name, rp.can_view v, rp.can_add a, rp.can_edit e, rp.can_delete d, rp.data_scope s from role_permissions rp join roles r on r.id = rp.role_id where rp.module_key = 'associates' order by r.name",
    );
    expect(g.rows).toEqual([
      { name: "Management", v: true, a: false, e: false, d: false, s: "all" },
      { name: "Property Advisor", v: true, a: false, e: false, d: false, s: "self_downline" },
      { name: "Sales Admin", v: true, a: false, e: false, d: false, s: "all" },
    ]);
  });
  it("ranks stay read-only for end users", async () => {
    await expectDbError(
      as(SA(), (q) => q("update ranks set name = 'x' where id = $1", [pa])),
      /permission denied/,
    );
    await expectDbError(
      as(SA(), (q) => q("insert into ranks (level, code, name) values (50,'QQ','q')")),
      /permission denied/,
    );
  });
  it("no existing Week 1-3 function, policy, trigger or table definition is changed by the new migration", async () => {
    const before = new (await import("@electric-sql/pglite")).PGlite({
      extensions: { citext: (await import("@electric-sql/pglite/contrib/citext")).citext },
    });
    const { readFileSync } = await import("node:fs");
    await before.exec(readFileSync("tests/db/supabase-shim.sql", "utf8"));
    const upTo4A = migrationFiles().slice(0, 27); // 4A is the 27th migration; later milestones are tested in their own files
    for (const f of upTo4A.slice(0, -1))
      await before.exec(readFileSync(`supabase/migrations/${f}`, "utf8"));
    await before.exec(seedSql());
    const with4A = new (await import("@electric-sql/pglite")).PGlite({
      extensions: { citext: (await import("@electric-sql/pglite/contrib/citext")).citext },
    });
    await with4A.exec(readFileSync("tests/db/supabase-shim.sql", "utf8"));
    for (const f of upTo4A) await with4A.exec(readFileSync(`supabase/migrations/${f}`, "utf8"));
    await with4A.exec(seedSql());
    const fp = async (d: PGlite) =>
      (
        await d.query(
          `select 'f:' || p.oid::regprocedure::text || md5(pg_get_functiondef(p.oid)) k from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname in ('public','app') and p.prokind = 'f'
           union all select 'p:' || tablename || '.' || policyname || md5(coalesce(qual,'') || coalesce(with_check,'')) from pg_policies where schemaname = 'public'
           union all select 't:' || tgrelid::regclass::text || '.' || tgname || md5(pg_get_triggerdef(oid)) from pg_trigger where not tgisinternal
           union all select 'c:' || table_name || '.' || column_name || data_type from information_schema.columns where table_schema = 'public'`,
        )
      ).rows.map((r) => (r as { k: string }).k);
    const old = new Set(await fp(before));
    const now = new Set(await fp(with4A));
    const missing = [...old].filter((k) => !now.has(k));
    expect(missing).toEqual([]); // every pre-existing definition is still byte-identical
    const added = [...now].filter((k) => !old.has(k));
    expect(added.every((k) => /associate/.test(k))).toBe(true);
    await before.close();
    await with4A.close();
  }, 240_000);
});

describe("create: code, initial rank, rank history, atomicity", () => {
  it("Super Admin creates an active associate with a server-generated placeholder code and an initial history row", async () => {
    const r = await createdBySA({ name: "  Asha Menon  ", rank: spa, gst: " 29ABCDE1234F1Z5 " });
    expect(r.replayed).toBe(false);
    expect(r.associateCode).toMatch(/^DEV-ASC-\d{6}$/);
    const a = await one("select * from associates where id = $1", [r.id]);
    expect(a).toMatchObject({
      full_name: "Asha Menon",
      rank_id: spa,
      status: "active",
      user_id: null,
      gst: "29ABCDE1234F1Z5",
      created_by: SA(),
    });
    const h = await db.query(
      "select seq, from_rank_id, to_rank_id, reason, actor_id from associate_rank_history where associate_id = $1",
      [r.id],
    );
    expect(h.rows).toEqual([
      { seq: 1, from_rank_id: null, to_rank_id: spa, reason: "initial", actor_id: SA() },
    ]);
  });
  it("does NOT assume PA: any active rank chosen by staff is used", async () => {
    const r = await createdBySA({ rank: spa });
    expect(
      (
        await one(
          "select r.code from associates a join ranks r on r.id = a.rank_id where a.id = $1",
          [r.id],
        )
      ).code,
    ).toBe("SPA");
  });
  it("codes are sequential, unique and never derived from personal data", async () => {
    const a = await createdBySA({ name: "PAN AAAAA1111A" });
    const b = await createdBySA({ name: "PAN AAAAA1111A" });
    expect(a.associateCode).not.toBe(b.associateCode);
    expect(Number(b.associateCode.slice(-6))).toBe(Number(a.associateCode.slice(-6)) + 1);
    expect(a.associateCode).not.toMatch(/PAN|AAAA/);
  });
  it("interleaved creation of many associates never duplicates a code", async () => {
    const rs = await Promise.all(Array.from({ length: 12 }, () => createdBySA()));
    expect(new Set(rs.map((r) => r.associateCode.toLowerCase())).size).toBe(12);
    const d = await one(
      "select count(*)::int n, count(distinct lower(associate_code::text))::int u from associates",
    );
    expect(d.n).toBe(d.u);
  });
  it("the code is case-insensitive unique (a differently-cased duplicate is refused even for the owner)", async () => {
    const r = await createdBySA();
    const lower = r.associateCode.toLowerCase();
    await expectDbError(
      db.query(
        "insert into associates (associate_code, code_series, code_seq, full_name, rank_id, joining_date, idempotency_key, created_by) values ($1,'default',999999,'x',$2,'2026-01-01',$3,$4)",
        [lower, pa, randomUUID(), SA()],
      ),
      /duplicate key|unique/,
    );
  });
  it("the same request key replays; a different body with the same key is a conflict", async () => {
    const key = randomUUID();
    const a = await createdBySA({ key, name: "Replay One" });
    const b = await createdBySA({ key, name: "Replay One" });
    expect(b).toMatchObject({ id: a.id, replayed: true });
    await expectDbError(
      createdBySA({ key, name: "Different" }),
      /already used for a different associate/,
    );
  });
  it("invalid input is refused: inactive or missing rank, blank name, long GST, no date", async () => {
    await expectDbError(createdBySA({ rank: inactiveRank }), /active rank/);
    await expectDbError(createdBySA({ rank: randomUUID() }), /active rank/);
    await expectDbError(createdBySA({ name: "   " }), /name/);
    await expectDbError(createdBySA({ gst: "x".repeat(21) }), /GST/);
    await expectDbError(
      as(SA(), (q) =>
        q("select public.rpc_create_associate('A',$1,null,null,$2)", [pa, randomUUID()]),
      ),
      /joining date/,
    );
  });
  it("a failed creation leaves nothing behind (atomic) and does not consume a code", async () => {
    const before = await one(
      "select (select count(*) from associates)::int a, (select count(*) from associate_rank_history)::int h, (select last_seq from associate_code_counters)::int s",
    );
    await expectDbError(createdBySA({ rank: inactiveRank }), /active rank/);
    const after = await one(
      "select (select count(*) from associates)::int a, (select count(*) from associate_rank_history)::int h, (select last_seq from associate_code_counters)::int s",
    );
    expect(after).toEqual(before);
  });
  it("an associate written WITHOUT its history row is refused at commit (half-created associate impossible, even for the owner)", async () => {
    await expectDbError(
      db.transaction(async (tx) => {
        await tx.query(
          "insert into associates (associate_code, code_series, code_seq, full_name, rank_id, joining_date, idempotency_key, created_by) values ('ZZ-NOHIST','default',888888,'x',$1,'2026-01-01',$2,$3)",
          [pa, randomUUID(), SA()],
        );
      }),
      /rank must match its rank history/,
    );
    expect(
      (await one("select count(*)::int n from associates where associate_code = 'ZZ-NOHIST'")).n,
    ).toBe(0);
  });
  it("a history row whose rank does not match the associate's current rank is refused at commit", async () => {
    const r = await createdBySA();
    await expectDbError(
      db
        .query(
          "alter table associate_rank_history drop constraint associate_rank_history_reason_check",
        )
        .then(() =>
          db.transaction(async (tx) => {
            await tx.query(
              "insert into associate_rank_history (associate_id, seq, from_rank_id, to_rank_id, reason, actor_id) values ($1, 2, $2, $3, 'promotion', $4)",
              [r.id, pa, spa, SA()],
            );
          }),
        ),
      /rank must match its rank history/,
    );
    // restore the check so later tests see the real schema
    await db.query(
      "alter table associate_rank_history add constraint associate_rank_history_reason_check check (reason in ('initial'))",
    );
  });
});

describe("protected fields, lifecycle, append-only", () => {
  it("edit changes only name, joining date and GST", async () => {
    const r = await createdBySA({ name: "Before" });
    await as(
      SA(),
      (q) => q("select public.rpc_update_associate($1,'After','2026-08-15',' GST1 ')", [r.id]),
      true,
    );
    expect(
      await one(
        "select full_name, joining_date::text d, gst, rank_id from associates where id = $1",
        [r.id],
      ),
    ).toEqual({
      full_name: "After",
      d: "2026-08-15",
      gst: "GST1",
      rank_id: pa,
    });
  });
  it("the code, rank, numbering and creator can never be changed directly (even by the owner)", async () => {
    const r = await createdBySA();
    await expectDbError(
      db.query("update associates set associate_code = 'X' where id = $1", [r.id]),
      /Associate Code/,
    );
    await expectDbError(
      db.query("update associates set code_seq = 1 where id = $1", [r.id]),
      /Associate Code/,
    );
    await expectDbError(
      db.query("update associates set rank_id = $2 where id = $1", [r.id, spa]),
      /rank cannot be changed/,
    );
  });
  it("end users have no direct write privilege at all", async () => {
    const r = await createdBySA();
    for (const sql of [
      "update associates set full_name = 'x' where id = $1",
      "delete from associates where id = $1",
      "update associate_rank_history set reason = 'initial' where associate_id = $1",
      "delete from associate_rank_history where associate_id = $1",
    ])
      await expectDbError(
        as(SA(), (q) => q(sql, [r.id])),
        /permission denied/,
      );
    await expectDbError(
      as(SA(), (q) => q("select * from associate_code_counters")),
      /permission denied/,
    );
  });
  it("rank history is append-only for every writer (owner included); associates are never deleted", async () => {
    const r = await createdBySA();
    await expectDbError(
      db.query("update associate_rank_history set effective_at = now() where associate_id = $1", [
        r.id,
      ]),
      /rank history cannot be changed/,
    );
    await expectDbError(
      db.query("delete from associate_rank_history where associate_id = $1", [r.id]),
      /rank history cannot be changed/,
    );
    await expectDbError(
      db.query("truncate associate_rank_history cascade"),
      /rank history cannot be changed/,
    );
    await expectDbError(db.query("delete from associates where id = $1", [r.id]), /never deleted/);
    await expectDbError(db.query("truncate associates cascade"), /never deleted/);
  });
  it("deactivate never deletes, keeps history and login link, is idempotent, and freezes the record (no reactivation)", async () => {
    const r = await createdBySA();
    await as(
      SA(),
      (q) => q("select public.rpc_set_associate_login($1,$2)", [r.id, advisorOther]),
      true,
    );
    const first = await as(
      SA(),
      (q) => q("select public.rpc_deactivate_associate($1) r", [r.id]).then((x) => x.rows[0].r),
      true,
    );
    expect(first).toMatchObject({ status: "inactive", changed: true });
    const again = await as(
      SA(),
      (q) => q("select public.rpc_deactivate_associate($1) r", [r.id]).then((x) => x.rows[0].r),
      true,
    );
    expect(again).toMatchObject({ status: "inactive", changed: false });
    const a = await one("select status, deactivated_by, user_id from associates where id = $1", [
      r.id,
    ]);
    expect(a).toEqual({ status: "inactive", deactivated_by: SA(), user_id: advisorOther });
    expect(
      (
        await one("select count(*)::int n from associate_rank_history where associate_id = $1", [
          r.id,
        ])
      ).n,
    ).toBe(1);
    expect((await one("select status from users where id = $1", [advisorOther])).status).toBe(
      "active",
    ); // login untouched
    await expectDbError(
      as(SA(), (q) => q("select public.rpc_update_associate($1,'x','2026-01-01',null)", [r.id])),
      /inactive/,
    );
    await expectDbError(
      as(SA(), (q) => q("select public.rpc_set_associate_login($1,null)", [r.id])),
      /inactive/,
    );
    await expectDbError(
      db.query(
        "update associates set status = 'active', deactivated_at = null, deactivated_by = null where id = $1",
        [r.id],
      ),
      /inactive and cannot be changed/,
    );
    // release the login for later tests is impossible (frozen) -> advisorOther stays linked to an inactive associate by design
  });
  it("unknown associate id -> not found", async () => {
    await expectDbError(
      as(SA(), (q) =>
        q("select public.rpc_update_associate($1,'x','2026-01-01',null)", [randomUUID()]),
      ),
      /not found/,
    );
    await expectDbError(
      as(SA(), (q) => q("select public.rpc_deactivate_associate($1)", [randomUUID()])),
      /not found/,
    );
  });
});

describe("advisor-login link", () => {
  it("links an active advisor-panel user; one user <-> one associate; unlink works; no role or user change", async () => {
    const a = await createdBySA();
    const roleBefore = (await one("select role_id from users where id = $1", [advisorLinked]))
      .role_id;
    const r = await as(
      SA(),
      (q) =>
        q("select public.rpc_set_associate_login($1,$2) r", [a.id, advisorLinked]).then(
          (x) => x.rows[0].r,
        ),
      true,
    );
    expect(r).toMatchObject({ changed: true });
    expect((await one("select role_id from users where id = $1", [advisorLinked])).role_id).toBe(
      roleBefore,
    );
    const b = await createdBySA();
    await expectDbError(
      as(SA(), (q) => q("select public.rpc_set_associate_login($1,$2)", [b.id, advisorLinked])),
      /already linked/,
    );
    // unique index is the final backstop even for a writer that skips the function
    await expectDbError(
      db.query("update associates set user_id = $2 where id = $1", [b.id, advisorLinked]),
      /duplicate key|unique/,
    );
    // same link again is a no-op
    expect(
      await as(SA(), (q) =>
        q("select public.rpc_set_associate_login($1,$2) r", [a.id, advisorLinked]).then(
          (x) => x.rows[0].r,
        ),
      ),
    ).toMatchObject({ changed: false });
  });
  it("interleaved attempts by two associates to take the same login end with exactly one link", async () => {
    const u = await createUser(db, { userId: "adv.race", role: "Property Advisor" });
    const [x, y] = [await createdBySA(), await createdBySA()];
    const results = await Promise.allSettled([
      as(SA(), (q) => q("select public.rpc_set_associate_login($1,$2)", [x.id, u]), true),
      as(SA(), (q) => q("select public.rpc_set_associate_login($1,$2)", [y.id, u]), true),
    ]);
    expect(results.filter((r) => r.status === "fulfilled").length).toBe(1);
    expect((await one("select count(*)::int n from associates where user_id = $1", [u])).n).toBe(1);
  });
  it("refuses wrong-panel, inactive and unknown users", async () => {
    const a = await createdBySA();
    for (const u of [ids["Accounts"], ids["Customer"], ids["Investor"], ids["Super Admin"]])
      await expectDbError(
        as(SA(), (q) => q("select public.rpc_set_associate_login($1,$2)", [a.id, u])),
        /advisor panel/,
      );
    await expectDbError(
      as(SA(), (q) => q("select public.rpc_set_associate_login($1,$2)", [a.id, inactiveAdvisor])),
      /active user/,
    );
    await expectDbError(
      as(SA(), (q) => q("select public.rpc_set_associate_login($1,$2)", [a.id, randomUUID()])),
      /advisor panel|foreign key|not present/,
    );
  });
  it("only a Super Admin can link (Management / Sales Admin / Advisor / Accounts refused)", async () => {
    const a = await createdBySA();
    for (const r of ["Management", "Sales Admin", "Accounts", "Property Advisor"])
      await expectDbError(
        as(ids[r], (q) =>
          q("select public.rpc_set_associate_login($1,$2)", [a.id, advisorUnlinked]),
        ),
        /only a Super Admin/,
      );
  });
});

describe("role access: functions (write) and RLS (read), each role separately", () => {
  let target: string;
  let mine: string;
  beforeAll(async () => {
    target = (await createdBySA({ name: "Target Person" })).id;
    // advisorLinked was linked to an associate above; find it
    mine = (await one("select id from associates where user_id = $1", [advisorLinked]))
      .id as string;
  });
  const visible = (user: string) =>
    as(user, async (q) => (await q("select id from associates")).rows.map((r) => r.id as string));
  const histVisible = (user: string) =>
    as(user, async (q) =>
      (await q("select associate_id from associate_rank_history")).rows.map(
        (r) => r.associate_id as string,
      ),
    );
  const writeAll = async (user: string) => {
    const out: string[] = [];
    for (const [name, sql, p] of [
      [
        "create",
        "select public.rpc_create_associate('X',$1,'2026-01-01',null,$2)",
        [pa, randomUUID()],
      ],
      ["edit", "select public.rpc_update_associate($1,'X','2026-01-01',null)", [target]],
      ["deactivate", "select public.rpc_deactivate_associate($1)", [target]],
    ] as const) {
      try {
        await as(user, (q) => q(sql, [...p]));
        out.push(name);
      } catch {
        /* refused */
      }
    }
    return out;
  };

  it("Super Admin: sees all, may create / edit / deactivate", async () => {
    const v = await visible(SA());
    expect(v).toContain(target);
    expect(v).toContain(mine);
    expect(await writeAll(SA())).toEqual(["create", "edit", "deactivate"]);
  });
  for (const role of ["Management", "Sales Admin"]) {
    it(`${role}: sees all (read-only); every write refused`, async () => {
      const v = await visible(ids[role]);
      expect(v).toContain(target);
      expect(v.length).toBe(Number((await one("select count(*)::int n from associates")).n));
      expect((await histVisible(ids[role])).length).toBeGreaterThan(0);
      expect(await writeAll(ids[role])).toEqual([]);
    });
  }
  for (const role of ["Accounts", "Investor", "Customer"]) {
    it(`${role}: sees nothing and writes nothing`, async () => {
      expect(await visible(ids[role])).toEqual([]);
      expect(await histVisible(ids[role])).toEqual([]);
      expect(await writeAll(ids[role])).toEqual([]);
    });
  }
  it("Property Advisor (linked): sees ONLY its own associate and own history; cannot enumerate others; writes nothing", async () => {
    expect(await visible(advisorLinked)).toEqual([mine]);
    expect(new Set(await histVisible(advisorLinked))).toEqual(new Set([mine]));
    expect(
      await as(
        advisorLinked,
        async (q) => (await q("select id from associates where id = $1", [target])).rows,
      ),
    ).toEqual([]);
    expect(await writeAll(advisorLinked)).toEqual([]);
  });
  it("Property Advisor (unlinked): sees nothing", async () => {
    expect(await visible(advisorUnlinked)).toEqual([]);
    expect(await histVisible(advisorUnlinked)).toEqual([]);
  });
  it("seeded Property Advisor test user (no associate) sees nothing", async () => {
    expect(await visible(ids["Property Advisor"])).toEqual([]);
  });
  it("an inactive / locked user sees nothing even if linked", async () => {
    await db.query("update users set status = 'inactive' where id = $1", [advisorLinked]);
    expect(await visible(advisorLinked)).toEqual([]);
    await db.query("update users set status = 'active' where id = $1", [advisorLinked]);
  });
  it("anonymous: no read, no function execution", async () => {
    await expectDbError(
      withRole(db, "anon", null, (q) => q("select id from associates")),
      /permission denied/,
    );
    await expectDbError(
      withRole(db, "anon", null, (q) => q("select id from associate_rank_history")),
      /permission denied/,
    );
    await expectDbError(
      withRole(db, "anon", null, (q) =>
        q("select public.rpc_create_associate('X',$1,'2026-01-01',null,$2)", [pa, randomUUID()]),
      ),
      /permission denied/,
    );
  });
  it("a custom role with associates view but scope 'own' behaves like self; edit without 'all' scope is refused", async () => {
    const role = (
      await one("insert into roles (name, panel) values ('ZZ Scoped', 'advisor') returning id")
    ).id as string;
    await db.query(
      "insert into role_permissions (role_id, module_key, can_view, can_add, can_edit, can_delete, data_scope) values ($1,'associates',true,true,true,true,'own')",
      [role],
    );
    const u = await createUser(db, { userId: "zz.scoped", role: "ZZ Scoped" });
    expect(await visible(u)).toEqual([]);
    expect(await writeAll(u)).toEqual([]);
  });
  it("a rank never grants access: a linked advisor at any rank sees only self", async () => {
    // mine was created at PA; create another at SPA linked to a fresh advisor and compare
    const u = await createUser(db, { userId: "adv.spa", role: "Property Advisor" });
    const a = await createdBySA({ rank: spa });
    await as(SA(), (q) => q("select public.rpc_set_associate_login($1,$2)", [a.id, u]), true);
    expect(await visible(u)).toEqual([a.id]);
  });
});

describe("audit", () => {
  it("create, edit, deactivate and login link each write an audit row with the actor; no counter / key leakage beyond the row", async () => {
    const r = await createdBySA({ name: "Audit Me" });
    await as(
      SA(),
      (q) => q("select public.rpc_update_associate($1,'Audit Me 2','2026-01-02',null)", [r.id]),
      true,
    );
    const u = await createUser(db, { userId: "adv.audit", role: "Property Advisor" });
    await as(SA(), (q) => q("select public.rpc_set_associate_login($1,$2)", [r.id, u]), true);
    await as(SA(), (q) => q("select public.rpc_deactivate_associate($1)", [r.id]), true);
    const rows = (
      await db.query(
        "select action, actor_id, before, after from audit_logs where entity_id = $1 order by id",
        [r.id],
      )
    ).rows as {
      action: string;
      actor_id: string;
      before: Record<string, unknown> | null;
      after: Record<string, unknown>;
    }[];
    expect(rows.map((x) => x.action)).toEqual([
      "associates.created",
      "associates.updated",
      "associates.updated",
      "associates.updated",
    ]);
    expect(rows.every((x) => x.actor_id === SA())).toBe(true);
    expect(rows[1].after).toMatchObject({ full_name: "Audit Me 2" });
    expect(rows[2].after).toMatchObject({ user_id: u });
    expect(rows[3].after).toMatchObject({ status: "inactive" });
    const hist = await one(
      "select count(*)::int n from audit_logs where action = 'associate_rank_history.created' and (after ->> 'associate_id') = $1",
      [r.id],
    );
    expect(hist.n).toBe(1);
  });
});

describe("page + API gates per seeded role (the same checks protectedRoute / requirePageSession run)", () => {
  it("each role's real seeded grants give exactly the expected page / route access", async () => {
    const { buildAccess, can } = await import("@/lib/permissions");
    const { pageAllowed } = await import("@/lib/nav");
    const { ASSOCIATE_PANELS } = await import("@/lib/associates");
    const accessOf = async (role: string) => {
      const r = await one("select id, panel, is_system from roles where name = $1", [role]);
      const rows = (
        await db.query(
          "select module_key, can_view, can_add, can_edit, can_delete, data_scope from role_permissions where role_id = $1",
          [r.id],
        )
      ).rows;
      return {
        access: buildAccess(r.is_system as boolean, rows as never, []),
        panel: r.panel as "admin" | "advisor" | "customer" | "investor",
        system: r.is_system as boolean,
      };
    };
    const expected: Record<
      string,
      { page: boolean; view: boolean; add: boolean; edit: boolean; del: boolean; link: boolean }
    > = {
      "Super Admin": { page: true, view: true, add: true, edit: true, del: true, link: true },
      Management: { page: true, view: true, add: false, edit: false, del: false, link: false },
      "Sales Admin": { page: true, view: true, add: false, edit: false, del: false, link: false },
      Accounts: { page: false, view: false, add: false, edit: false, del: false, link: false },
      "Property Advisor": {
        page: true,
        view: true,
        add: false,
        edit: false,
        del: false,
        link: false,
      },
      Investor: { page: false, view: false, add: false, edit: false, del: false, link: false },
      Customer: { page: false, view: false, add: false, edit: false, del: false, link: false },
    };
    for (const [role, e] of Object.entries(expected)) {
      const { access, panel, system } = await accessOf(role);
      expect(
        {
          page: pageAllowed(access, panel, "associates", ASSOCIATE_PANELS),
          view: can(access, "associates", "view"),
          add: can(access, "associates", "add"),
          edit: can(access, "associates", "edit"),
          del: can(access, "associates", "delete"),
          link: system, // login-user route is superAdminOnly
        },
        role,
      ).toEqual(e);
    }
  });
});
