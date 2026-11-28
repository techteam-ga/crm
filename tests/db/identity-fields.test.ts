import type { PGlite } from "@electric-sql/pglite";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asUser, createUser, expectDbError, freshDb } from "./helpers";

/** UAT fixes — 20270503100000_identity_fields: profession / Aadhaar / PAN, optional customer source, rpc_set_associate_identity. */
type Q = (s: string, p?: unknown[]) => Promise<{ rows: Record<string, any>[] }>; // eslint-disable-line @typescript-eslint/no-explicit-any
let db: PGlite;
let sa: string;
let advisor: string;
let rankId: string;

const as = <T>(u: string, fn: (q: Q) => Promise<T>, commit = false) =>
  asUser(db, u, fn as never, { commit }) as Promise<T>;
const createAssociate = (name: string) =>
  as(
    sa,
    (q) =>
      q("select public.rpc_create_associate($1,$2,$3,$4,$5,$6,$7,$8) r", [
        name,
        rankId,
        "2026-11-01",
        null,
        randomUUID(),
        null,
        null,
        null,
      ]).then((r) => (r.rows[0].r as { id: string }).id),
    true,
  );

beforeAll(async () => {
  db = await freshDb();
  sa = await createUser(db, { userId: "id.super", role: "Super Admin" });
  advisor = await createUser(db, { userId: "id.adv", role: "Property Advisor" });
  rankId = (await db.query<{ id: string }>("select id from ranks where code = 'PA'")).rows[0].id;
});
afterAll(async () => db?.close());

describe("associate identity columns", () => {
  it("rpc_set_associate_identity stores profession / normalised aadhaar / upper-case PAN", async () => {
    const id = await createAssociate("Identity One");
    await as(
      sa,
      (q) =>
        q("select public.rpc_set_associate_identity($1,$2,$3,$4)", [
          id,
          "Business",
          "2341 2341 2346",
          "abcde1234f",
        ]),
      true,
    );
    const r = (await db.query("select profession, aadhaar, pan from associates where id = $1", [id])).rows[0];
    expect(r).toEqual({ profession: "Business", aadhaar: "234123412346", pan: "ABCDE1234F" });
  });
  it("rejects a profession outside the list, a malformed Aadhaar or PAN", async () => {
    const id = await createAssociate("Identity Two");
    await expectDbError(
      as(sa, (q) => q("select public.rpc_set_associate_identity($1,$2,null,null)", [id, "Astronaut"])),
      /associates_profession_check/,
    );
    await expectDbError(
      as(sa, (q) => q("select public.rpc_set_associate_identity($1,null,$2,null)", [id, "1234"])),
      /associates_aadhaar_check/,
    );
    await expectDbError(
      as(sa, (q) => q("select public.rpc_set_associate_identity($1,null,null,$2)", [id, "12345ABCDE"])),
      /associates_pan_check/,
    );
  });
  it("only staff with associates add/edit and scope 'all' may call it", async () => {
    const id = await createAssociate("Identity Three");
    await expectDbError(
      as(advisor, (q) => q("select public.rpc_set_associate_identity($1,'Business',null,null)", [id])),
      /SIGNATURE_FORBIDDEN/,
    );
  });
});

describe("customers: optional source, aadhaar / pan checks", () => {
  it("a customer can be created without a Customer Source (Add Associate booking section)", async () => {
    const id = await as(
      sa,
      (q) =>
        q("insert into customers (name, aadhaar, pan) values ('No Source', '498765432102', 'ABCDE1234F') returning id").then(
          (r) => r.rows[0].id as string,
        ),
      true,
    );
    const r = (await db.query("select source_id from customers where id = $1", [id])).rows[0];
    expect(r).toEqual({ source_id: null });
  });
  it("a given source must still be an active Customer Source", async () => {
    const rank = (await db.query<{ id: string }>("select id from master_items where master_type <> 'customer_source' limit 1")).rows[0];
    await expectDbError(
      as(sa, (q) => q("insert into customers (name, source_id) values ('Bad', $1)", [rank.id])),
      /customer source must be an active Customer Source/,
    );
  });
  it("rejects malformed Aadhaar / PAN", async () => {
    await expectDbError(
      as(sa, (q) => q("insert into customers (name, aadhaar) values ('X', '12')")),
      /customers_aadhaar_check/,
    );
    await expectDbError(
      as(sa, (q) => q("insert into customers (name, pan) values ('X', 'pan')")),
      /customers_pan_check/,
    );
  });
});
