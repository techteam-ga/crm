// @vitest-environment node
import type { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { asUser, createUser, expectDbError, freshDb } from "./helpers";

/**
 * Milestone 3 decision 2: "cannot grant what you do not hold". Every test here is a privilege-escalation
 * attempt by a NON-Super-Admin that must fail at the database layer. Runs on PGlite (see supabase/README.md).
 */
let db: PGlite;
let sa: string; // Super Admin
let delegate: string; // holds a limited set of rights, plus roles administration
let roleIds: Record<string, string>;

const grid = (...rows: Record<string, unknown>[]) => JSON.stringify(rows);
const save = (who: string, role: string, g: string, actions: string[] = []) =>
  asUser(
    db,
    who,
    (q) =>
      q("select public.rpc_replace_role_permissions($1, $2::jsonb, $3::text[])", [
        roleIds[role],
        g,
        actions,
      ]),
    { commit: true },
  );

beforeEach(async () => {
  db = await freshDb();
  sa = await createUser(db, { userId: "root.admin", role: "Super Admin" });
  // Delegate: may administer roles/users, and personally holds customers(view, own), bookings(view+add, own),
  // masters(view+edit), and the action payout.verify. Nothing else.
  await db.exec(`
    insert into roles (name, panel) values ('Delegate', 'admin'), ('Target', 'admin'), ('Stronger', 'admin'),
      ('Customer Panel Role', 'customer'), ('Advisor Admin', 'advisor');
    insert into role_permissions (role_id, module_key, can_view, can_add, can_edit, can_delete, data_scope)
    select r.id, v.m, v.v, v.a, v.e, v.d, v.s from roles r join (values
      ('settings_roles','settings_roles', true,true,true,true,'all'),
      ('settings_users','settings_users', true,true,true,false,'all'),
      ('customers','customers', true,false,false,false,'own'),
      ('bookings','bookings', true,true,false,false,'own'),
      ('masters','masters', true,false,true,false,'all')
    ) v(x, m, v, a, e, d, s) on r.name = 'Delegate' ;
    insert into role_action_grants (role_id, action_key) select id, 'payout.verify' from roles where name = 'Delegate';
    -- 'Stronger' holds things the delegate does not
    insert into role_permissions (role_id, module_key, can_view, can_edit) select id, 'accounts', true, true from roles where name = 'Stronger';
    -- an advisor-panel role that is allowed to administer roles
    insert into role_permissions (role_id, module_key, can_view, can_add, can_edit, can_delete)
      select id, 'settings_roles', true, true, true, true from roles where name = 'Advisor Admin';
  `);
  roleIds = Object.fromEntries(
    (
      await db.query<{ name: string; id: string }>("select name::text name, id from roles")
    ).rows.map((r) => [r.name, r.id]),
  );
  delegate = await createUser(db, { userId: "delegate.user", role: "Delegate" });
});
afterEach(async () => {
  await db.close();
});

const permsOf = async (role: string) =>
  (
    await db.query(
      "select module_key, can_view, can_add, can_edit, can_delete, data_scope from role_permissions where role_id = $1 order by 1",
      [roleIds[role]],
    )
  ).rows;

describe("cannot grant a module permission you do not hold", () => {
  it("rejects a module the caller has no access to", async () => {
    await expectDbError(
      save(delegate, "Target", grid({ module_key: "accounts", can_view: true })),
      /cannot grant permissions/,
    );
    expect(await permsOf("Target")).toEqual([]);
  });

  it("rejects an Add/Edit/Delete bit the caller lacks on a module they can view", async () => {
    await expectDbError(
      save(
        delegate,
        "Target",
        grid({ module_key: "customers", can_view: true, can_edit: true, data_scope: "own" }),
      ),
      /cannot grant permissions/,
    );
    await expectDbError(
      save(delegate, "Target", grid({ module_key: "masters", can_view: true, can_delete: true })),
      /cannot grant permissions/,
    );
    await expectDbError(
      save(
        delegate,
        "Target",
        grid({ module_key: "bookings", can_view: true, can_edit: true, data_scope: "own" }),
      ),
      /cannot grant permissions/,
    );
  });

  it("allows granting a subset of what the caller holds", async () => {
    await save(
      delegate,
      "Target",
      grid(
        { module_key: "customers", can_view: true, data_scope: "own" },
        { module_key: "bookings", can_view: true, can_add: true, data_scope: "own" },
        { module_key: "masters", can_view: true, can_edit: true, data_scope: "all" },
      ),
    );
    expect(await permsOf("Target")).toHaveLength(3);
  });

  it("blocks a mixed grid when even one row exceeds the caller's authority (all-or-nothing)", async () => {
    await expectDbError(
      save(
        delegate,
        "Target",
        grid(
          { module_key: "customers", can_view: true, data_scope: "own" },
          { module_key: "emi", can_view: true },
        ),
      ),
      /cannot grant permissions/,
    );
    expect(await permsOf("Target")).toEqual([]);
  });
});

describe("cannot grant a stronger data scope", () => {
  it.each(["all", "self_downline"])("rejects widening 'own' to '%s'", async (scope) => {
    await expectDbError(
      save(
        delegate,
        "Target",
        grid({ module_key: "customers", can_view: true, data_scope: scope }),
      ),
      /cannot grant permissions/,
    );
  });

  it("allows an equal or narrower scope", async () => {
    await save(
      delegate,
      "Target",
      grid({ module_key: "customers", can_view: true, data_scope: "own" }),
    );
    expect((await permsOf("Target"))[0]).toMatchObject({ data_scope: "own" });
  });

  it("rejects a scope when the caller holds the module with no view at all", async () => {
    await expectDbError(
      save(delegate, "Target", grid({ module_key: "plots", can_view: true, data_scope: "own" })),
      /cannot grant permissions/,
    );
  });
});

describe("cannot grant a special action you do not hold", () => {
  it("rejects an action the caller lacks", async () => {
    await expectDbError(
      save(delegate, "Target", grid(), ["payout.approve"]),
      /cannot grant permissions/,
    );
    await expectDbError(
      save(delegate, "Target", grid(), ["emi_red.approve"]),
      /cannot grant permissions/,
    );
    await expectDbError(
      save(delegate, "Target", grid(), ["payout.verify", "investment.verify"]),
      /cannot grant permissions/,
    );
  });

  it("allows an action the caller holds", async () => {
    await save(delegate, "Target", grid(), ["payout.verify"]);
    const r = await db.query("select action_key from role_action_grants where role_id = $1", [
      roleIds["Target"],
    ]);
    expect(r.rows).toEqual([{ action_key: "payout.verify" }]);
  });
});

describe("cannot use role editing to escalate yourself", () => {
  it("rejects adding a grant to the caller's OWN role", async () => {
    await expectDbError(
      save(delegate, "Delegate", grid({ module_key: "accounts", can_view: true })),
      /cannot grant permissions/,
    );
    await expectDbError(
      save(
        delegate,
        "Delegate",
        grid(
          { module_key: "customers", can_view: true, data_scope: "all" },
          {
            module_key: "settings_roles",
            can_view: true,
            can_add: true,
            can_edit: true,
            can_delete: true,
          },
        ),
      ),
      /cannot grant permissions/,
    );
  });

  it("rejects adding a special action to the caller's own role", async () => {
    await expectDbError(
      save(
        delegate,
        "Delegate",
        grid({ module_key: "settings_roles", can_view: true, can_edit: true }),
        ["payout.approve"],
      ),
      /cannot grant permissions/,
    );
  });

  it("cannot change their own role assignment either", async () => {
    await expectDbError(
      asUser(db, delegate, (q) =>
        q("update users set role_id = $2 where id = $1", [delegate, roleIds["Target"]]),
      ),
      /cannot change your own role|outside your authority/,
    );
  });

  it("cannot reach powerful access by creating a new role and assigning it to a colleague they control... (assign needs authority)", async () => {
    await save(
      delegate,
      "Target",
      grid({ module_key: "customers", can_view: true, data_scope: "own" }),
    );
    // Stronger role is outside authority: cannot be assigned.
    const au = await db.query<{ id: string }>(
      "insert into auth.users (email) values ('z@z.invalid') returning id",
    );
    await expectDbError(
      asUser(db, delegate, (q) =>
        q(
          "insert into users (id, user_id, full_name, role_id) values ($1, 'strong.user', 'S', $2)",
          [au.rows[0].id, roleIds["Stronger"]],
        ),
      ),
      /outside your authority/,
    );
    // a role within authority can be assigned
    await asUser(db, delegate, async (q) => {
      expect(
        (
          await q(
            "insert into users (id, user_id, full_name, role_id) values ($1, 'weak.user', 'W', $2)",
            [au.rows[0].id, roleIds["Target"]],
          )
        ).affectedRows,
      ).toBe(1);
    });
  });
});

describe("roles outside the caller's authority are untouchable", () => {
  it("cannot rewrite, strip, rename or delete a role that holds more than the caller", async () => {
    await expectDbError(save(delegate, "Stronger", grid()), /outside your authority/);
    expect(await permsOf("Stronger")).toHaveLength(1);
    await asUser(db, delegate, async (q) => {
      expect(
        (await q("update roles set description = 'pwned' where id = $1", [roleIds["Stronger"]]))
          .affectedRows,
      ).toBe(0);
      expect((await q("delete from roles where id = $1", [roleIds["Stronger"]])).affectedRows).toBe(
        0,
      );
    });
  });

  it("can still manage a role within authority (rename, delete)", async () => {
    await asUser(db, delegate, async (q) => {
      expect(
        (await q("update roles set description = 'ok' where id = $1", [roleIds["Target"]]))
          .affectedRows,
      ).toBe(1);
      expect((await q("delete from roles where id = $1", [roleIds["Target"]])).affectedRows).toBe(
        1,
      );
    });
  });

  it("Super Admin may grant anything, including unreleased modules and any action", async () => {
    await save(
      sa,
      "Stronger",
      grid({ module_key: "emi", can_view: true, can_edit: true, data_scope: "all" }),
      ["emi_red.approve", "payout.approve"],
    );
    expect(await permsOf("Stronger")).toHaveLength(1);
  });

  it("nobody — not even Super Admin — can store grants on the system role", async () => {
    const sys = (await db.query<{ id: string }>("select id from roles where is_system")).rows[0].id;
    await expectDbError(
      asUser(db, sa, (q) =>
        q("select public.rpc_replace_role_permissions($1, '[]'::jsonb, '{}')", [sys]),
      ),
      /implicit full access/,
    );
    await expectDbError(
      asUser(db, delegate, (q) =>
        q("select public.rpc_replace_role_permissions($1, '[]'::jsonb, '{}')", [sys]),
      ),
      /implicit full access/,
    );
  });

  it("end users have no direct write path to role_permissions / role_action_grants", async () => {
    await expectDbError(
      asUser(db, delegate, (q) =>
        q(
          "insert into role_permissions (role_id, module_key, can_view) values ($1, 'customers', true)",
          [roleIds["Target"]],
        ),
      ),
      /permission denied/i,
    );
    await expectDbError(
      asUser(db, delegate, (q) => q("update role_permissions set can_view = true")),
      /permission denied/i,
    );
    await expectDbError(
      asUser(db, delegate, (q) => q("delete from role_action_grants")),
      /permission denied/i,
    );
  });

  it("a caller without settings_roles.edit cannot call the function even with valid data", async () => {
    const plain = await createUser(db, { userId: "no.rights", role: "Customer" });
    await expectDbError(save(plain, "Target", grid()), /not allowed to edit role permissions/);
  });
});

describe("role / panel privilege", () => {
  it("a non-admin-panel administrator cannot create or move a role into the admin panel", async () => {
    const adv = await createUser(db, { userId: "advisor.admin", role: "Advisor Admin" });
    await expectDbError(
      asUser(db, adv, (q) => q("insert into roles (name, panel) values ('Sneaky Admin', 'admin')")),
      /row-level security/i,
    );
    await expectDbError(
      asUser(db, adv, (q) =>
        q("insert into roles (name, panel) values ('Sneaky Customer', 'customer')"),
      ),
      /row-level security/i,
    );
    await asUser(db, adv, async (q) => {
      expect(
        (await q("insert into roles (name, panel) values ('Own Panel Role', 'advisor')"))
          .affectedRows,
      ).toBe(1);
    });
  });

  it("an admin-panel administrator may create non-admin and admin roles, but never a system role", async () => {
    await asUser(db, delegate, async (q) => {
      expect(
        (await q("insert into roles (name, panel) values ('Cust A', 'customer')")).affectedRows,
      ).toBe(1);
      expect(
        (await q("insert into roles (name, panel) values ('Admin B', 'admin')")).affectedRows,
      ).toBe(1);
    });
    await expectDbError(
      asUser(db, delegate, (q) =>
        q("insert into roles (name, panel, is_system) values ('Evil', 'admin', true)"),
      ),
      /row-level security|unique|duplicate/i,
    );
  });

  it("re-paneling an existing role into a panel the caller may not use is rejected", async () => {
    const adv = await createUser(db, { userId: "advisor.admin2", role: "Advisor Admin" });
    await db.exec("insert into roles (name, panel) values ('Movable', 'advisor')");
    await expectDbError(
      asUser(db, adv, (q) => q("update roles set panel = 'admin' where name = 'Movable'")),
      /row-level security/i,
    );
  });

  it("a non-admin-panel administrator cannot edit permissions of an admin-panel role", async () => {
    const adv = await createUser(db, { userId: "advisor.admin3", role: "Advisor Admin" });
    await expectDbError(save(adv, "Target", grid()), /outside your authority/);
  });

  it("assigning the Super Admin role is Super-Admin-only; delegates cannot touch Super Admin accounts", async () => {
    const sys = (await db.query<{ id: string }>("select id from roles where is_system")).rows[0].id;
    const victim = await createUser(db, { userId: "ordinary.user", role: "Target" });
    await expectDbError(
      asUser(db, delegate, (q) => q("update users set role_id = $2 where id = $1", [victim, sys])),
      /only a Super Admin/,
    );
    await expectDbError(
      asUser(db, delegate, (q) => q("select public.rpc_set_user_status($1, 'inactive')", [sa])),
      /only a Super Admin can modify/,
    );
    await expectDbError(
      asUser(db, delegate, (q) => q("update users set full_name = 'x' where id = $1", [sa])),
      /only a Super Admin can modify/,
    );
  });

  it("rpc_assignable_roles lists only roles inside the caller's authority", async () => {
    await save(sa, "Target", grid({ module_key: "customers", can_view: true, data_scope: "own" }));
    const rows = await asUser(db, delegate, async (q) =>
      (await q("select name from public.rpc_assignable_roles()")).rows.map((r) => r.name),
    );
    expect(rows).toContain("Target");
    expect(rows).not.toContain("Stronger");
    expect(rows).not.toContain("Super Admin");
    const adminRows = await asUser(db, sa, async (q) =>
      (await q("select name from public.rpc_assignable_roles()")).rows.map((r) => r.name),
    );
    expect(adminRows).toContain("Super Admin");
  });

  it("audits successful permission saves with the acting user", async () => {
    await save(
      delegate,
      "Target",
      grid({ module_key: "customers", can_view: true, data_scope: "own" }),
    );
    const r = await db.query(
      "select actor_login, action from audit_logs where action = 'role_permissions.created'",
    );
    expect(r.rows[0]).toMatchObject({ actor_login: "delegate.user" });
  });
});
