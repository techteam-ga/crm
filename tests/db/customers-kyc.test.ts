// @vitest-environment node
import type { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { asUser, createUser, expectDbError, freshDb, ROLE_NAMES, withRole } from "./helpers";

/**
 * Week 2 / Milestone 6 — customers, nominees, KYC document METADATA (FR-CRM-001..005). PGlite + shim: proves SQL, constraints,
 * triggers, RLS and grants. It does NOT test Supabase Storage (no object storage is emulated) — see tests/integration TODOs.
 * Document-type rows created here are TEST FIXTURES only: the real master stays empty until the client supplies values.
 */
let db: PGlite;
const ids: Record<string, string> = {};
let userA: string;
let userB: string; // two customer-panel logins
let custA: string;
let custB: string;
let custPlain: string;
let sourceId: string;
let docType: string;
let inactiveDocType: string;
const login = (r: string) => r.toLowerCase().replace(/\s+/g, ".") + ".t";
const uuid = () => crypto.randomUUID();

const n = async (
  q: (s: string, p?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>,
  sql: string,
  p: unknown[] = [],
) => Number((await q(sql, p)).rows[0].n);
const audit = async (action: string) =>
  (await db.query(`select * from audit_logs where action = $1 order by id`, [action])).rows as {
    actor_login: string;
    entity_id: string;
    before: Record<string, unknown> | null;
    after: Record<string, unknown> | null;
  }[];
const insertDoc = (
  q: (s: string, p?: unknown[]) => Promise<unknown>,
  customer: string,
  over: Partial<{
    path: string;
    type: string;
    ct: string;
    size: number;
    sha: string;
    by: string;
  }> = {},
) =>
  q(
    `insert into customer_documents (customer_id, document_type_id, storage_path, original_filename, content_type, size_bytes, sha256, created_by)
     values ($1, $2, $3, 'id.pdf', $4, $5, $6, $7)`,
    [
      customer,
      over.type ?? docType,
      over.path ?? `customers/${customer}/${uuid()}.pdf`,
      over.ct ?? "application/pdf",
      over.size ?? 1234,
      over.sha ?? "a".repeat(64),
      over.by ?? null,
    ],
  );

beforeEach(async () => {
  db = await freshDb();
  for (const r of ROLE_NAMES) ids[r] = await createUser(db, { userId: login(r), role: r });
  userA = await createUser(db, { userId: "customer.a", role: "Customer" });
  userB = await createUser(db, { userId: "customer.b", role: "Customer" });
  sourceId = (
    await db.query<{ id: string }>(
      "select id from master_items where master_type='customer_source' and label='Website'",
    )
  ).rows[0].id;
  const mk = async (name: string, user: string | null) =>
    (
      await db.query<{ id: string }>(
        "insert into customers (name, phone, email, source_id, user_id) values ($1, '9000000001', $2, $3, $4) returning id",
        [name, `${name.replace(/\W/g, "").toLowerCase()}@example.test`, sourceId, user],
      )
    ).rows[0].id;
  custA = await mk("Customer A", userA);
  custB = await mk("Customer B", userB);
  custPlain = await mk("Plain Customer", null);
  await db.exec("update users set must_change_password = false");
  docType = (
    await db.query<{ id: string }>(
      "insert into master_items (master_type, label) values ('document_type', 'TEST ID DOC') returning id",
    )
  ).rows[0].id;
  inactiveDocType = (
    await db.query<{ id: string }>(
      "insert into master_items (master_type, label, is_active) values ('document_type', 'TEST RETIRED DOC', false) returning id",
    )
  ).rows[0].id;
});
afterEach(async () => {
  await db.close();
});

describe("schema and constraints", () => {
  it("only the name is required (the Customer Source became optional: 20270503100000_identity_fields); contact fields and GST are optional", async () => {
    await db.query("insert into customers (name, source_id) values ('Minimal', $1)", [sourceId]);
    // A customer added from the Add Associate booking section has no source (UAT request); the API still requires it on the Customers screen.
    await db.query("insert into customers (name) values ('No Source')");
    await expectDbError(
      db.query("insert into customers (source_id) values ($1)", [sourceId]),
      /not-null|null value|Customer Source/i,
    );
  });

  it("validates trimmed lengths and email shape", async () => {
    const bad = (cols: string, v: unknown) =>
      db.query(`insert into customers (name, source_id, ${cols}) values ('X', $1, $2)`, [
        sourceId,
        v,
      ]);
    await expectDbError(
      db.query("insert into customers (name, source_id) values ('', $1)", [sourceId]),
      /check constraint/i,
    );
    await expectDbError(
      db.query("insert into customers (name, source_id) values (' padded ', $1)", [sourceId]),
      /check constraint/i,
    );
    await expectDbError(
      db.query("insert into customers (name, source_id) values ($2, $1)", [
        sourceId,
        "n".repeat(121),
      ]),
      /check constraint/i,
    );
    await expectDbError(bad("email", "not-an-email"), /check constraint/i);
    await expectDbError(bad("phone", "1".repeat(31)), /check constraint/i);
    await expectDbError(bad("gst", "G".repeat(21)), /check constraint/i);
    await expectDbError(bad("address", ""), /check constraint/i);
  });

  it("DUPLICATES: no uniqueness is invented — identical names, phones and emails are all accepted (SRS defines no rule)", async () => {
    for (let i = 0; i < 2; i++)
      await db.query(
        "insert into customers (name, phone, email, source_id) values ('Same Name', '9111111111', 'same@example.test', $1)",
        [sourceId],
      );
    expect(
      await n(
        (s, p) => db.query(s, p),
        "select count(*) n from customers where name = 'Same Name'",
      ),
    ).toBe(2);
  });

  it("customer source must be an ACTIVE item of the customer_source master (no free text, no other master)", async () => {
    const pay = (
      await db.query<{ id: string }>(
        "insert into master_items (master_type, label) values ('payment_mode', 'Cash TEST') returning id",
      )
    ).rows[0].id;
    await expectDbError(
      db.query("insert into customers (name, source_id) values ('X', $1)", [pay]),
      /Customer Source/,
    );
    await expectDbError(
      db.query("insert into customers (name, source_id) values ('X', $1)", [docType]),
      /Customer Source/,
    );
    await expectDbError(
      db.query("insert into customers (name, source_id) values ('X', $1)", [uuid()]),
      /foreign key|Customer Source/i,
    );
    const retired = (
      await db.query<{ id: string }>(
        "insert into master_items (master_type, label, is_active) values ('customer_source', 'Retired TEST', false) returning id",
      )
    ).rows[0].id;
    await expectDbError(
      db.query("insert into customers (name, source_id) values ('X', $1)", [retired]),
      /Customer Source/,
    );
    await expectDbError(
      db.query("update customers set source_id = $2 where id = $1", [custPlain, retired]),
      /Customer Source/,
    );
    // an existing customer whose source is later deactivated can still be edited otherwise
    await db.query("update master_items set is_active = false where id = $1", [sourceId]);
    await db.query("update customers set name = 'Renamed Plain' where id = $1", [custPlain]);
  });

  it("the customer table carries no booking or payment columns (4B-2 adds only the introducing associate)", async () => {
    const cols = (
      await db.query<{ column_name: string }>(
        "select column_name from information_schema.columns where table_schema='public' and table_name='customers'",
      )
    ).rows.map((r) => r.column_name);
    expect(cols.sort()).toEqual([
      "aadhaar",
      "address",
      "associate_id",
      "created_at",
      "created_by",
      "email",
      "gst",
      "id",
      "name",
      "pan",
      "phone",
      "source_id",
      "updated_at",
      "updated_by",
      "user_id",
    ]);
  });

  it("customers and documents can never be deleted by end users; documents are append-only for everyone", async () => {
    await expectDbError(
      asUser(db, ids["Super Admin"], (q) => q("delete from customers")),
      /permission denied/i,
    );
    await insertDoc((s, p) => db.query(s, p), custA);
    await expectDbError(
      asUser(db, ids["Super Admin"], (q) => q("delete from customer_documents")),
      /permission denied/i,
    );
    await expectDbError(
      asUser(db, ids["Super Admin"], (q) =>
        q("update customer_documents set original_filename = 'x'"),
      ),
      /permission denied/i,
    );
    await expectDbError(
      db.query("update customer_documents set original_filename = 'x'"),
      /cannot be changed or removed/,
    );
    await expectDbError(db.query("delete from customer_documents"), /cannot be changed or removed/);
    await expectDbError(
      withRole(db, "service_role", null, (q) => q("delete from customer_documents")),
      /cannot be changed or removed/,
    );
    await expectDbError(db.query("delete from customers where id = $1", [custA]), /foreign key/i); // has a document
  });
});

describe("customer login relationship (no credentials, never automatic)", () => {
  it("links to an application user; the link is unique; only customer-panel users qualify", async () => {
    await expectDbError(
      db.query("update customers set user_id = $2 where id = $1", [custPlain, userA]),
      /unique|duplicate/i,
    );
    await expectDbError(
      db.query("update customers set user_id = $2 where id = $1", [custPlain, ids["Sales Admin"]]),
      /customer panel/,
    );
    await db.query("update customers set user_id = $2 where id = $1", [custPlain, ids["Customer"]]); // a customer-panel user
    expect(
      (await db.query("select user_id from customers where id = $1", [custPlain])).rows[0],
    ).toEqual({ user_id: ids["Customer"] });
  });
  it("only a Super Admin may link or unlink a login through a user session", async () => {
    await expectDbError(
      asUser(db, ids["Sales Admin"], (q) =>
        q("update customers set user_id = $2 where id = $1", [custPlain, ids["Customer"]]),
      ),
      /only a Super Admin/,
    );
    await expectDbError(
      asUser(db, ids["Sales Admin"], (q) =>
        q("update customers set user_id = null where id = $1", [custA]),
      ),
      /only a Super Admin/,
    );
    await asUser(db, ids["Super Admin"], async (q) =>
      expect(
        (await q("update customers set user_id = $2 where id = $1", [custPlain, ids["Customer"]]))
          .affectedRows,
      ).toBe(1),
    );
    await expectDbError(
      asUser(db, ids["Sales Admin"], (q) =>
        q("insert into customers (name, source_id, user_id) values ('Sneaky', $1, $2)", [
          sourceId,
          ids["Customer"],
        ]),
      ),
      /only a Super Admin/,
    );
  });
  it("no customer user is created automatically and public.users holds no customer credentials", async () => {
    expect(
      (
        await db.query(
          "select count(*)::int n from users where id not in (select id from users where user_id::text in ('customer.a','customer.b')) and role_id = (select id from roles where name='Customer')",
        )
      ).rows[0],
    ).toEqual({ n: 1 });
  });
});

describe("RLS — the seven seeded roles + two customer logins (Table 9 defaults)", () => {
  it("Super Admin and Sales Admin (Full): add and edit customers", async () => {
    for (const who of ["Super Admin", "Sales Admin"]) {
      await asUser(db, ids[who], async (q) => {
        expect(await n(q, "select count(*) n from customers")).toBe(3);
        expect(
          (
            await q("insert into customers (name, source_id) values ($2, $1)", [
              sourceId,
              `By ${who}`,
            ])
          ).affectedRows,
        ).toBe(1);
        expect(
          (await q("update customers set gst = 'GST1' where id = $1", [custPlain])).affectedRows,
        ).toBe(1);
      });
    }
  });
  it.each(["Management", "Accounts"])(
    "%s (View all): sees every customer, every write is refused",
    async (role) => {
      await asUser(db, ids[role], async (q) => {
        expect(await n(q, "select count(*) n from customers")).toBe(3);
        expect(await n(q, "select count(*) n from customer_kyc_summary")).toBe(3);
        expect((await q("update customers set name = 'Hacked'")).affectedRows).toBe(0);
      });
      await expectDbError(
        asUser(db, ids[role], (q) =>
          q("insert into customers (name, source_id) values ('H', $1)", [sourceId]),
        ),
        /row-level security/i,
      );
      await expectDbError(
        asUser(db, ids[role], (q) =>
          q("insert into nominees (customer_id, name) values ($1, 'H')", [custA]),
        ),
        /row-level security/i,
      );
      await expectDbError(
        asUser(db, ids[role], (q) => insertDoc(q, custA)),
        /row-level security/i,
      );
    },
  );
  it("Property Advisor ('own customers') sees NOTHING until the booking/associate relationship exists — fail closed, no guessing", async () => {
    await asUser(db, ids["Property Advisor"], async (q) => {
      expect(await n(q, "select count(*) n from customers")).toBe(0);
      expect(await n(q, "select count(*) n from nominees")).toBe(0);
      expect(await n(q, "select count(*) n from customer_documents")).toBe(0);
    });
    await expectDbError(
      asUser(db, ids["Property Advisor"], (q) =>
        q("insert into customers (name, source_id) values ('A', $1)", [sourceId]),
      ),
      /row-level security/i,
    );
  });
  it("Investor: no customer access (Table 9 'No')", async () => {
    await asUser(db, ids["Investor"], async (q) =>
      expect(await n(q, "select count(*) n from customers")).toBe(0),
    );
  });
  it("Customer ('own profile'): sees ONLY the customer record linked to their own login; cannot edit it", async () => {
    await asUser(db, userA, async (q) => {
      expect((await q("select name from customers")).rows).toEqual([{ name: "Customer A" }]);
      expect(await n(q, "select count(*) n from customers where id = $1", [custB])).toBe(0);
      expect(
        (await q("update customers set name = 'Mine' where id = $1", [custA])).affectedRows,
      ).toBe(0); // view-only role
      expect(
        (await q("update customers set name = 'Theirs' where id = $1", [custB])).affectedRows,
      ).toBe(0);
    });
    await expectDbError(
      asUser(db, userA, (q) =>
        q("insert into customers (name, source_id) values ('New', $1)", [sourceId]),
      ),
      /row-level security/i,
    );
  });
  it("CROSS-CUSTOMER isolation: a customer login cannot read or write another customer's nominees, documents or summary", async () => {
    await insertDoc((s, p) => db.query(s, p), custA);
    await insertDoc((s, p) => db.query(s, p), custB);
    await db.query(
      "insert into nominees (customer_id, name) values ($1, 'Nominee of A'), ($2, 'Nominee of B')",
      [custA, custB],
    );
    await asUser(db, userA, async (q) => {
      expect((await q("select name from nominees")).rows).toEqual([{ name: "Nominee of A" }]);
      expect(await n(q, "select count(*) n from customer_documents")).toBe(1);
      expect(
        await n(q, "select count(*) n from customer_documents where customer_id = $1", [custB]),
      ).toBe(0);
      expect((await q("select customer_id from customer_kyc_summary")).rows).toEqual([
        { customer_id: custA },
      ]);
    });
    await expectDbError(
      asUser(db, userA, (q) => insertDoc(q, custB)),
      /row-level security/i,
    );
    await expectDbError(
      asUser(db, userA, (q) => insertDoc(q, custA)),
      /row-level security/i,
    ); // no Add permission even on own record
    await expectDbError(
      asUser(db, userA, (q) =>
        q("insert into nominees (customer_id, name) values ($1, 'X')", [custB]),
      ),
      /row-level security/i,
    );
  });
  it("inactive users, locked users and users of an inactive role see nothing", async () => {
    const inactive = await createUser(db, {
      userId: "inactive.sales",
      role: "Sales Admin",
      status: "inactive",
    });
    const locked = await createUser(db, {
      userId: "locked.sales",
      role: "Sales Admin",
      lockedUntil: new Date(Date.now() + 600_000).toISOString(),
    });
    await db.exec(
      "insert into roles (name, panel, is_active) values ('Retired CRM', 'admin', false); insert into role_permissions (role_id, module_key, can_view, can_add, can_edit) select id, 'customers', true, true, true from roles where name = 'Retired CRM'",
    );
    const retired = await createUser(db, { userId: "retired.crm", role: "Retired CRM" });
    for (const u of [inactive, locked, retired]) {
      await asUser(db, u, async (q) =>
        expect(await n(q, "select count(*) n from customers")).toBe(0),
      );
      await expectDbError(
        asUser(db, u, (q) =>
          q("insert into customers (name, source_id) values ('X', $1)", [sourceId]),
        ),
        /row-level security/i,
      );
    }
  });
  it("anon has no access to any customer object", async () => {
    for (const t of ["customers", "nominees", "customer_documents", "customer_kyc_summary"])
      await expectDbError(
        withRole(db, "anon", null, (q) => q(`select * from ${t}`)),
        /permission denied/i,
      );
  });
  it("owner-style scopes other than the customer's own login FAIL CLOSED: self_downline sees nothing; 'own' for a staff role sees nothing", async () => {
    await db.exec(`insert into roles (name, panel) values ('Downline CRM', 'admin');
      insert into role_permissions (role_id, module_key, can_view, can_add, can_edit, data_scope) select id, 'customers', true, true, true, 'self_downline' from roles where name = 'Downline CRM';`);
    const u = await createUser(db, { userId: "downline.crm", role: "Downline CRM" });
    await asUser(db, u, async (q) =>
      expect(await n(q, "select count(*) n from customers")).toBe(0),
    );
    await expectDbError(
      asUser(db, u, (q) =>
        q("insert into customers (name, source_id) values ('X', $1)", [sourceId]),
      ),
      /row-level security/i,
    );
  });
  it("each action bit is separate: edit-only cannot create customers or upload; add-only cannot edit", async () => {
    await db.exec(`insert into roles (name, panel) values ('Edit Only CRM', 'admin'), ('Add Only CRM', 'admin');
      insert into role_permissions (role_id, module_key, can_view, can_edit) select id, 'customers', true, true from roles where name = 'Edit Only CRM';
      insert into role_permissions (role_id, module_key, can_view, can_add) select id, 'customers', true, true from roles where name = 'Add Only CRM';`);
    const ed = await createUser(db, { userId: "edit.only", role: "Edit Only CRM" });
    const ad = await createUser(db, { userId: "add.only", role: "Add Only CRM" });
    await expectDbError(
      asUser(db, ed, (q) =>
        q("insert into customers (name, source_id) values ('X', $1)", [sourceId]),
      ),
      /row-level security/i,
    );
    await expectDbError(
      asUser(db, ed, (q) => insertDoc(q, custA)),
      /row-level security/i,
    ); // "Upload KYC (Add)"
    await asUser(db, ed, async (q) => {
      expect(
        (await q("update customers set phone = '1' where id = $1", [custA])).affectedRows,
      ).toBe(1);
      expect(
        (await q("insert into nominees (customer_id, name) values ($1, 'N')", [custA]))
          .affectedRows,
      ).toBe(1);
    });
    await asUser(db, ad, async (q) => {
      expect(
        (await q("update customers set phone = '2' where id = $1", [custA])).affectedRows,
      ).toBe(0);
      expect(
        (await q("insert into customers (name, source_id) values ('Added', $1)", [sourceId]))
          .affectedRows,
      ).toBe(1);
      expect(await insertDoc(q, custA).then(() => 1)).toBe(1);
    });
    await expectDbError(
      asUser(db, ad, (q) =>
        q("insert into nominees (customer_id, name) values ($1, 'N')", [custA]),
      ),
      /row-level security/i,
    );
  });
});

describe("nominees (fields are not defined by the SRS: only a name is required)", () => {
  it("validates and is editable by customers.edit holders", async () => {
    await expectDbError(
      db.query("insert into nominees (customer_id, name) values ($1, '')", [custA]),
      /check constraint/i,
    );
    await expectDbError(
      db.query("insert into nominees (customer_id, name) values (gen_random_uuid(), 'X')"),
      /foreign key/i,
    );
    await asUser(
      db,
      ids["Sales Admin"],
      async (q) => {
        expect(
          (
            await q(
              "insert into nominees (customer_id, name, relationship, phone) values ($1, 'Asha', 'Spouse', '9')",
              [custA],
            )
          ).affectedRows,
        ).toBe(1);
        expect(
          (await q("update nominees set relationship = 'Sibling' where name = 'Asha'"))
            .affectedRows,
        ).toBe(1);
      },
      { commit: true },
    );
    expect((await audit("nominees.created"))[0]).toMatchObject({
      actor_login: login("Sales Admin"),
    });
  });
});

describe("KYC document metadata", () => {
  it("DEFAULT STATE: with no document types configured, no document can be recorded at all", async () => {
    await db.query("delete from master_items where master_type = 'document_type'");
    await expectDbError(
      insertDoc((s, p) => db.query(s, p), custA),
      /Document Type|foreign key/,
    );
    expect(
      await n(
        (s, p) => db.query(s, p),
        "select count(*) n from master_items where master_type = 'document_type'",
      ),
    ).toBe(0);
  });
  it("the seeded master has no document types (values are client-pending); only this test's fixtures exist here", async () => {
    const fresh = await freshDb();
    expect(
      (
        await fresh.query(
          "select count(*)::int n from master_items where master_type = 'document_type'",
        )
      ).rows[0],
    ).toEqual({ n: 0 });
    await fresh.close();
  });
  it("requires an ACTIVE document_type master item — no arbitrary strings, no other master, no retired type", async () => {
    await expectDbError(
      insertDoc((s, p) => db.query(s, p), custA, { type: sourceId }),
      /Document Type/,
    );
    await expectDbError(
      insertDoc((s, p) => db.query(s, p), custA, { type: inactiveDocType }),
      /Document Type/,
    );
    await expectDbError(
      insertDoc((s, p) => db.query(s, p), custA, { type: uuid() }),
      /foreign key|Document Type/i,
    );
    await insertDoc((s, p) => db.query(s, p), custA);
  });
  it("the storage key must live under THIS customer's prefix — forged / traversal / foreign keys are refused by the database", async () => {
    const db_ = (s: string, p?: unknown[]) => db.query(s, p);
    const u = uuid();
    for (const path of [
      `customers/${custB}/${u}.pdf`,
      `customers/${custA}/../${custB}/${u}.pdf`,
      `customers/${custA}/${u}.exe`,
      `customers/${custA}/${u}.pdf.exe`,
      `/customers/${custA}/${u}.pdf`,
      `customers/${custA}/notauuid.pdf`,
      `other/${custA}/${u}.pdf`,
      `customers/${custA}/${u}.PDF`,
      `https://evil.example/${u}.pdf`,
    ])
      await expectDbError(insertDoc(db_, custA, { path }), /check constraint/i);
    await insertDoc(db_, custA, { path: `customers/${custA}/${u}.pdf` });
    await expectDbError(
      insertDoc(db_, custA, { path: `customers/${custA}/${u}.pdf` }),
      /unique|duplicate/i,
    );
  });
  it("only the technical allowlist of content types, positive size and a real sha-256 are accepted", async () => {
    const db_ = (s: string, p?: unknown[]) => db.query(s, p);
    for (const ct of [
      "text/html",
      "application/x-msdownload",
      "image/svg+xml",
      "application/octet-stream",
    ])
      await expectDbError(insertDoc(db_, custA, { ct }), /check constraint/i);
    await expectDbError(insertDoc(db_, custA, { size: 0 }), /check constraint/i);
    await expectDbError(insertDoc(db_, custA, { sha: "xyz" }), /check constraint/i);
    for (const ct of ["application/pdf", "image/jpeg", "image/png"])
      await insertDoc(db_, custA, {
        ct,
        path: `customers/${custA}/${uuid()}.${ct === "image/jpeg" ? "jpg" : ct === "image/png" ? "png" : "pdf"}`,
      });
  });
  it("the uploader is whoever is signed in — a forged created_by is overwritten", async () => {
    await asUser(db, ids["Sales Admin"], (q) => insertDoc(q, custA, { by: ids["Super Admin"] }), {
      commit: true,
    });
    expect((await db.query("select created_by from customer_documents")).rows[0]).toEqual({
      created_by: ids["Sales Admin"],
    });
  });
  it("kyc summary counts documents per customer and respects RLS", async () => {
    await insertDoc((s, p) => db.query(s, p), custA);
    await insertDoc((s, p) => db.query(s, p), custA);
    const r = (
      await db.query(
        "select customer_id, document_count, last_uploaded_at is not null as has from customer_kyc_summary order by document_count desc",
      )
    ).rows as { customer_id: string; document_count: number; has: boolean }[];
    expect(r[0]).toMatchObject({ customer_id: custA, document_count: 2, has: true });
    expect(r.find((x) => x.customer_id === custPlain)).toMatchObject({
      document_count: 0,
      has: false,
    });
  });
});

describe("audit (FR-AUT-007) — no document content, no keys, no links", () => {
  it("records customers.created / updated and customer_documents.created with the storage key REDACTED", async () => {
    await asUser(
      db,
      ids["Sales Admin"],
      async (q) => {
        await q("insert into customers (name, phone, source_id) values ('Audited', '9', $1)", [
          sourceId,
        ]);
        await q("update customers set phone = '10' where name = 'Audited'");
      },
      { commit: true },
    );
    await asUser(db, ids["Sales Admin"], (q) => insertDoc(q, custA), { commit: true });
    expect(
      (await audit("customers.created")).some(
        (e) =>
          (e.after as { name: string }).name === "Audited" &&
          e.actor_login === login("Sales Admin"),
      ),
    ).toBe(true);
    expect((await audit("customers.updated"))[0]).toMatchObject({
      before: { phone: "9" },
      after: { phone: "10" },
    });
    const d = (await audit("customer_documents.created"))[0];
    expect(d.after).toMatchObject({ storage_path: "[redacted]", content_type: "application/pdf" });
    const dump = JSON.stringify(
      (
        await db.query(
          "select before, after from audit_logs where action like 'customer_documents.%'",
        )
      ).rows,
    );
    expect(dump).not.toMatch(/customers\/[0-9a-f-]{36}\//);
    expect(await audit("customers.deleted")).toEqual([]);
    expect(await audit("customer_documents.deleted")).toEqual([]);
  });
  it("document access is audited by the SERVER only (service role), recording ids and never a link or path", async () => {
    const doc = (
      await db.query<{ id: string }>(
        "insert into customer_documents (customer_id, document_type_id, storage_path, original_filename, content_type, size_bytes, sha256) values ($1,$2,$3,'a.pdf','application/pdf',5,$4) returning id",
        [custA, docType, `customers/${custA}/${uuid()}.pdf`, "b".repeat(64)],
      )
    ).rows[0].id;
    await withRole(
      db,
      "service_role",
      null,
      (q) =>
        q("select public.rpc_audit_document_access($1,$2,$3,'10.0.0.1','ua')", [
          ids["Sales Admin"],
          custA,
          doc,
        ]),
      { commit: true },
    );
    const e = (await audit("customer_documents.accessed"))[0];
    expect(e).toMatchObject({
      actor_login: login("Sales Admin"),
      entity_id: doc,
      after: { customer_id: custA },
    });
    expect(JSON.stringify(e)).not.toMatch(/https?:|storage|token|signed/i);
    for (const role of [ids["Super Admin"], ids["Sales Admin"]])
      await expectDbError(
        asUser(db, role, (q) =>
          q("select public.rpc_audit_document_access($1,$2,$3,null,null)", [role, custA, doc]),
        ),
        /permission denied/i,
      );
    await expectDbError(
      withRole(db, "anon", null, (q) =>
        q("select public.rpc_audit_document_access($1,$2,$3,null,null)", [
          ids["Super Admin"],
          custA,
          doc,
        ]),
      ),
      /permission denied/i,
    );
  });
  it("the audit writer refuses metadata containing links, paths or credentials", async () => {
    for (const meta of [
      { url: "https://x" },
      { signed_url: "x" },
      { storage_path: "x" },
      { path: "x" },
      { token: "x" },
      { password: "x" },
    ]) {
      await expectDbError(
        withRole(db, "service_role", null, (q) =>
          q(
            "select app.write_audit('customer_documents.accessed', null, 'x', 'success', 'customer_documents', null, $1::jsonb, null, null)",
            [JSON.stringify(meta)],
          ),
        ),
        /must not contain/,
      );
    }
  });
});

describe("private storage bucket and permission module", () => {
  it("the kyc-documents bucket is created PRIVATE with technical size and MIME limits (metadata only; no object storage is emulated)", async () => {
    const b = (
      await db.query(
        "select id, public, file_size_limit, allowed_mime_types from storage.buckets where id = 'kyc-documents'",
      )
    ).rows as {
      id: string;
      public: boolean;
      file_size_limit: string | number;
      allowed_mime_types: string[];
    }[];
    expect(b).toHaveLength(1);
    expect(b[0]).toMatchObject({ id: "kyc-documents", public: false });
    expect(Number(b[0].file_size_limit)).toBe(5 * 1024 * 1024);
    expect([...b[0].allowed_mime_types].sort()).toEqual([
      "application/pdf",
      "image/jpeg",
      "image/png",
    ]);
  });
  it("the customers permission module is released; delegates cannot grant customer rights they do not hold", async () => {
    expect(
      (await db.query("select released from permission_modules where key = 'customers'")).rows[0],
    ).toEqual({ released: true });
    await db.exec(`insert into roles (name, panel) values ('CRM Delegate', 'admin'), ('Target CRM', 'admin');
      insert into role_permissions (role_id, module_key, can_view, can_edit, can_delete, can_add, data_scope) select id, 'settings_roles', true, true, true, true, 'all' from roles where name = 'CRM Delegate';
      insert into role_permissions (role_id, module_key, can_view, data_scope) select id, 'customers', true, 'own' from roles where name = 'CRM Delegate';`);
    const d = await createUser(db, { userId: "crm.delegate", role: "CRM Delegate" });
    for (const g of [
      { can_view: true, can_edit: true, data_scope: "own" },
      { can_view: true, data_scope: "all" },
    ]) {
      await expectDbError(
        asUser(db, d, (q) =>
          q(
            "select public.rpc_replace_role_permissions((select id from roles where name='Target CRM'), $1::jsonb, '{}')",
            [JSON.stringify([{ module_key: "customers", ...g }])],
          ),
        ),
        /cannot grant permissions/,
      );
    }
  });
});
