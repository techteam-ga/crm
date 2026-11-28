// @vitest-environment node
import { createHash } from "node:crypto";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { KYC_MAX_BYTES, SIGNED_URL_TTL_SECONDS } from "@/lib/customers";
import { buildAccess } from "@/lib/permissions";
import {
  customerListQuerySchema,
  customerSchema,
  customerUpdateSchema,
  nomineeSchema,
} from "@/lib/schemas";
import { documentAccess, uploadDocument } from "@/server/services/customer-documents";
import {
  buildStorageKey,
  sanitizeFilename,
  sniffMime,
  validateUpload,
} from "@/server/storage/kyc-files";
import type { KycStorage } from "@/server/storage/kyc-storage";

const state = vi.hoisted(() => ({ current: { status: "anonymous" } as unknown }));
vi.mock("@/server/auth/session", () => ({ loadSession: async () => state.current }));

const bytes = (...b: number[]) => new Uint8Array(b);
const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a, 0x25]); // %PDF-1.4
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const JPG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46]);
const C1 = "11111111-1111-4111-8111-111111111111";
const D1 = "22222222-2222-4222-8222-222222222222";
const T1 = "33333333-3333-4333-8333-333333333333";
const META = { ip: "10.0.0.1", userAgent: "vitest" };

describe("file content sniffing (the browser's claim is never trusted)", () => {
  it("recognises exactly PDF, JPEG and PNG by magic bytes", () => {
    expect(sniffMime(PDF)).toBe("application/pdf");
    expect(sniffMime(JPG)).toBe("image/jpeg");
    expect(sniffMime(PNG)).toBe("image/png");
  });
  it.each([
    ["Windows executable (MZ)", bytes(0x4d, 0x5a, 0x90, 0, 3, 0, 0, 0)],
    ["ELF binary", bytes(0x7f, 0x45, 0x4c, 0x46, 2, 1, 1, 0)],
    ["shell script", new TextEncoder().encode("#!/bin/sh\nrm -rf /\n")],
    ["HTML", new TextEncoder().encode("<html><script>alert(1)</script>")],
    ["SVG", new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>')],
    ["GIF", new TextEncoder().encode("GIF89a....")],
    ["ZIP / Office", bytes(0x50, 0x4b, 3, 4, 0, 0)],
    ["PDF signature NOT at the start", new TextEncoder().encode("  %PDF-1.4")],
    ["truncated PNG signature", bytes(0x89, 0x50, 0x4e, 0x47)],
    ["empty", new Uint8Array()],
  ])("rejects %s", (_n, b) => expect(sniffMime(b)).toBeNull());
});

describe("upload validation", () => {
  const ok = (name: string, b = PDF, declared?: string) =>
    validateUpload({ name, bytes: b, declaredType: declared });
  it("accepts a genuine PDF / JPEG / PNG and computes the real SHA-256", () => {
    const r = ok("passport scan.pdf", PDF, "application/pdf");
    expect(r).toMatchObject({
      ok: true,
      mime: "application/pdf",
      ext: "pdf",
      safeName: "passport scan.pdf",
      size: PDF.byteLength,
    });
    expect((r as { sha256: string }).sha256).toBe(createHash("sha256").update(PDF).digest("hex"));
    expect(ok("a.jpg", JPG, "image/jpeg")).toMatchObject({ ok: true, ext: "jpg" });
    expect(ok("a.JPEG", JPG)).toMatchObject({ ok: true, ext: "jpg" });
    expect(ok("a.png", PNG, "image/png")).toMatchObject({ ok: true, ext: "png" });
    expect(ok("no-extension", PDF)).toMatchObject({ ok: true, ext: "pdf" });
    expect(ok("a.pdf", PDF, "application/octet-stream")).toMatchObject({ ok: true });
  });
  it("rejects empty and oversize files (technical 5 MB limit)", () => {
    expect(validateUpload({ name: "a.pdf", bytes: new Uint8Array() })).toMatchObject({
      ok: false,
      code: "EMPTY_FILE",
    });
    const big = new Uint8Array(KYC_MAX_BYTES + 1);
    big.set(PDF);
    expect(validateUpload({ name: "a.pdf", bytes: big })).toMatchObject({
      ok: false,
      code: "FILE_TOO_LARGE",
    });
    const exact = new Uint8Array(KYC_MAX_BYTES);
    exact.set(PDF);
    expect(validateUpload({ name: "a.pdf", bytes: exact })).toMatchObject({ ok: true });
  });
  it("rejects executables and scripts even when they are named .pdf / .jpg and declared as images", () => {
    for (const body of [
      bytes(0x4d, 0x5a, 0x90, 0, 3),
      new TextEncoder().encode("<?php system($_GET['c']); ?>"),
      new TextEncoder().encode("#!/bin/bash\n"),
    ]) {
      expect(
        validateUpload({ name: "invoice.pdf", bytes: body, declaredType: "application/pdf" }),
      ).toMatchObject({ ok: false, code: "UNSUPPORTED_TYPE" });
      expect(
        validateUpload({ name: "photo.jpg", bytes: body, declaredType: "image/jpeg" }),
      ).toMatchObject({ ok: false, code: "UNSUPPORTED_TYPE" });
    }
  });
  it("rejects a mismatch between content, declared type and extension (extension alone is never enough)", () => {
    expect(ok("a.pdf", PNG)).toMatchObject({ ok: false, code: "EXTENSION_MISMATCH" });
    expect(ok("a.png", PNG, "application/pdf")).toMatchObject({ ok: false, code: "TYPE_MISMATCH" });
    for (const name of ["a.pdf.exe", "a.exe", "a.php", "a.html", "a.svg", "a.js", "a.pdf.html"]) {
      expect(ok(name, PDF), name).toMatchObject({ ok: false, code: "EXTENSION_MISMATCH" });
    }
  });
});

describe("filename and storage key safety", () => {
  it("sanitises hostile display names (path traversal, control/bidi characters, null bytes, dots, length)", () => {
    expect(sanitizeFilename("../../etc/passwd")).toBe("passwd");
    expect(sanitizeFilename("C:\\Users\\victim\\id.pdf")).toBe("id.pdf");
    expect(sanitizeFilename("a/b\\c.pdf")).toBe("c.pdf");
    expect(sanitizeFilename("..hidden.pdf")).toBe("hidden.pdf");
    expect(sanitizeFilename("evil\u0000.pdf")).toBe("evil.pdf");
    expect(sanitizeFilename("gnp\u202Efdp.exe")).toBe("gnpfdp.exe"); // right-to-left override removed
    expect(sanitizeFilename("   ")).toBe("document");
    expect(sanitizeFilename("")).toBe("document");
    expect(sanitizeFilename("x".repeat(500) + ".pdf").length).toBeLessThanOrEqual(150);
    expect(sanitizeFilename("a\n\tb.pdf")).toBe("a b.pdf");
  });
  it("the object key is server-generated: customer prefix + random uuid + verified extension, never client input", () => {
    const a = buildStorageKey(C1, "pdf");
    const b = buildStorageKey(C1, "pdf");
    expect(a).toMatch(
      new RegExp(
        `^customers/${C1}/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\\.pdf$`,
      ),
    );
    expect(a).not.toBe(b);
    expect(buildStorageKey(C1, "jpg")).toMatch(/\.jpg$/);
  });
});

/** Chainable fake of the supabase-js builder: canned result per table, records .eq() filters and inserts. */
function fakeDb(
  results: Record<string, { data?: unknown; error?: { code?: string; message?: string } | null }>,
) {
  const calls: { table: string; op: string; arg?: unknown }[] = [];
  const from = (table: string) => {
    const res = results[table] ?? { data: [], error: null };
    const proxy: object = new Proxy(
      {},
      {
        get(_t, prop: string) {
          if (prop === "then")
            return (ok: (v: unknown) => unknown) =>
              ok({ data: res.data ?? null, error: res.error ?? null });
          if (prop === "maybeSingle" || prop === "single")
            return () =>
              Promise.resolve({
                data: Array.isArray(res.data) ? (res.data[0] ?? null) : (res.data ?? null),
                error: res.error ?? null,
              });
          return (...arg: unknown[]) => {
            calls.push({ table, op: prop, arg });
            return proxy;
          };
        },
      },
    );
    return proxy;
  };
  return { db: { from } as never, calls };
}
const fakeStorage = (over: Partial<KycStorage> = {}) => {
  const s = {
    upload: vi.fn(async () => undefined),
    remove: vi.fn(async () => undefined),
    signedUrl: vi.fn(async () => "https://signed.example/o?token=SECRET"),
    ...over,
  };
  return s as KycStorage & {
    upload: ReturnType<typeof vi.fn>;
    remove: ReturnType<typeof vi.fn>;
    signedUrl: ReturnType<typeof vi.fn>;
  };
};
const goodFile = { name: "id.pdf", declaredType: "application/pdf", bytes: PDF };

describe("uploadDocument — validation order and Storage/PostgreSQL compensation", () => {
  const happy = (): Parameters<typeof fakeDb>[0] => ({
    customers: { data: [{ id: C1 }] },
    master_items: { data: [{ id: T1, label: "Test type" }] },
    customer_documents: { data: { id: D1, created_at: "2026-10-04T00:00:00Z" } },
  });
  const deps = (r: ReturnType<typeof happy>, storage = fakeStorage()) => ({
    ...fakeDb(r),
    storage,
    auditAccess: vi.fn(),
  });

  it("stores the object under the customer's prefix, records metadata, and returns NO storage key", async () => {
    const d = deps(happy());
    const out = await uploadDocument(
      { db: d.db, storage: d.storage, auditAccess: d.auditAccess },
      C1,
      { documentTypeId: T1, file: goodFile },
    );
    const key = d.storage.upload.mock.calls[0][0] as string;
    expect(key).toMatch(new RegExp(`^customers/${C1}/[0-9a-f-]{36}\\.pdf$`));
    expect(d.storage.upload.mock.calls[0][2]).toBe("application/pdf");
    const row = d.calls.find((c) => c.table === "customer_documents" && c.op === "insert")!
      .arg as Record<string, unknown>[];
    expect(row[0]).toMatchObject({
      customer_id: C1,
      document_type_id: T1,
      storage_path: key,
      original_filename: "id.pdf",
      content_type: "application/pdf",
      size_bytes: PDF.byteLength,
    });
    expect(JSON.stringify(out)).not.toContain(key);
    expect(out).toMatchObject({ id: D1, documentTypeLabel: "Test type", filename: "id.pdf" });
  });

  it("REFUSES the upload when no document types are configured (client-pending master) — nothing is stored", async () => {
    const d = deps({ ...happy(), master_items: { data: [] } });
    await expect(
      uploadDocument(d, C1, { documentTypeId: T1, file: goodFile }),
    ).rejects.toMatchObject({ status: 409, code: "DOCUMENT_TYPES_NOT_CONFIGURED" });
    expect(d.storage.upload).not.toHaveBeenCalled();
  });
  it("rejects an arbitrary / foreign document type id before any storage call", async () => {
    const d = deps(happy());
    await expect(
      uploadDocument(d, C1, {
        documentTypeId: "44444444-4444-4444-8444-444444444444",
        file: goodFile,
      }),
    ).rejects.toMatchObject({ status: 422, code: "INVALID_DOCUMENT_TYPE" });
    expect(d.storage.upload).not.toHaveBeenCalled();
  });
  it("404 for an unknown / invisible customer (RLS) before any storage call", async () => {
    const d = deps({ ...happy(), customers: { data: [] } });
    await expect(
      uploadDocument(d, C1, { documentTypeId: T1, file: goodFile }),
    ).rejects.toMatchObject({ status: 404 });
    expect(d.storage.upload).not.toHaveBeenCalled();
  });
  it("rejects invalid / oversize / disguised files before any storage call (413 for size)", async () => {
    const d = deps(happy());
    await expect(
      uploadDocument(d, C1, {
        documentTypeId: T1,
        file: { name: "x.pdf", bytes: bytes(0x4d, 0x5a, 1, 2) },
      }),
    ).rejects.toMatchObject({ status: 422, code: "UNSUPPORTED_TYPE" });
    const big = new Uint8Array(KYC_MAX_BYTES + 1);
    big.set(PDF);
    await expect(
      uploadDocument(d, C1, { documentTypeId: T1, file: { name: "x.pdf", bytes: big } }),
    ).rejects.toMatchObject({ status: 413, code: "FILE_TOO_LARGE" });
    expect(d.storage.upload).not.toHaveBeenCalled();
  });
  it("COMPENSATES: metadata insert fails after the upload -> the object is deleted and the database error surfaces", async () => {
    const d = deps({
      ...happy(),
      customer_documents: {
        error: { code: "42501", message: "new row violates row-level security policy" },
      },
    });
    await expect(
      uploadDocument(d, C1, { documentTypeId: T1, file: goodFile }),
    ).rejects.toMatchObject({ code: "42501" });
    expect(d.storage.remove).toHaveBeenCalledTimes(1);
    expect(d.storage.remove.mock.calls[0][0]).toEqual([d.storage.upload.mock.calls[0][0]]); // exactly the object just written
  });
  it("if compensation ALSO fails, the original error still surfaces and an ORPHAN marker is logged", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const storage = fakeStorage({
      remove: vi.fn(async () => {
        throw new Error("storage down");
      }),
    });
    const d = deps(
      { ...happy(), customer_documents: { error: { code: "23514", message: "check" } } },
      storage,
    );
    await expect(
      uploadDocument(d, C1, { documentTypeId: T1, file: goodFile }),
    ).rejects.toMatchObject({ code: "23514" });
    expect(JSON.stringify(spy.mock.calls)).toContain("ORPHAN_STORAGE_OBJECT");
    spy.mockRestore();
  });
  it("if the upload itself fails, no metadata row is attempted (no DB-without-file state)", async () => {
    const storage = fakeStorage({
      upload: vi.fn(async () => {
        throw new Error("storage upload failed");
      }),
    });
    const d = deps(happy(), storage);
    await expect(uploadDocument(d, C1, { documentTypeId: T1, file: goodFile })).rejects.toThrow(
      /storage upload failed/,
    );
    expect(d.calls.some((c) => c.table === "customer_documents" && c.op === "insert")).toBe(false);
  });
});

describe("documentAccess — signed access authorisation (IDOR) and audit", () => {
  const row = {
    id: D1,
    storage_path: `customers/${C1}/9d3c9a4e-1111-4111-8111-111111111111.pdf`,
    original_filename: "id.pdf",
  };
  it("looks the document up by BOTH ids (a doc id from another customer never resolves) and issues a 60-second link", async () => {
    const f = fakeDb({ customer_documents: { data: [row] } });
    const storage = fakeStorage();
    const audit = vi.fn(async () => undefined);
    const out = await documentAccess(
      { db: f.db, storage, auditAccess: audit },
      C1,
      D1,
      "actor-1",
      META,
    );
    const eqs = f.calls.filter((c) => c.op === "eq").map((c) => c.arg);
    expect(eqs).toEqual(
      expect.arrayContaining([
        ["id", D1],
        ["customer_id", C1],
      ]),
    );
    expect(storage.signedUrl).toHaveBeenCalledWith(row.storage_path, SIGNED_URL_TTL_SECONDS);
    expect(SIGNED_URL_TTL_SECONDS).toBeLessThanOrEqual(120);
    expect(out).toMatchObject({ expiresInSeconds: SIGNED_URL_TTL_SECONDS, filename: "id.pdf" });
    expect(audit).toHaveBeenCalledWith("actor-1", C1, D1, META); // ids only — the link and key are never passed to the audit
  });
  it("404 and NO audit / NO signing for a document the caller cannot see or that belongs to another customer", async () => {
    const f = fakeDb({ customer_documents: { data: [] } });
    const storage = fakeStorage();
    const audit = vi.fn();
    await expect(
      documentAccess({ db: f.db, storage, auditAccess: audit }, C1, D1, "a", META),
    ).rejects.toMatchObject({ status: 404 });
    expect(audit).not.toHaveBeenCalled();
    expect(storage.signedUrl).not.toHaveBeenCalled();
  });
  it("fails CLOSED: if the access cannot be audited, no link is issued", async () => {
    const f = fakeDb({ customer_documents: { data: [row] } });
    const storage = fakeStorage();
    await expect(
      documentAccess(
        {
          db: f.db,
          storage,
          auditAccess: async () => {
            throw new Error("audit down");
          },
        },
        C1,
        D1,
        "a",
        META,
      ),
    ).rejects.toThrow(/audit down/);
    expect(storage.signedUrl).not.toHaveBeenCalled();
  });
  it("a missing object answers 404 FILE_UNAVAILABLE without leaking the key", async () => {
    const f = fakeDb({ customer_documents: { data: [row] } });
    const err = await documentAccess(
      {
        db: f.db,
        storage: fakeStorage({ signedUrl: vi.fn(async () => null) }),
        auditAccess: async () => undefined,
      },
      C1,
      D1,
      "a",
      META,
    ).catch((e) => e);
    expect(err).toMatchObject({ status: 404, code: "FILE_UNAVAILABLE" });
    expect(JSON.stringify(err.message)).not.toContain(row.storage_path);
  });
  it("never logs the signed link", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const f = fakeDb({ customer_documents: { data: [row] } });
    await documentAccess(
      { db: f.db, storage: fakeStorage(), auditAccess: async () => undefined },
      C1,
      D1,
      "a",
      META,
    );
    expect(JSON.stringify([spy.mock.calls, log.mock.calls])).not.toContain("SECRET");
    spy.mockRestore();
    log.mockRestore();
  });
});

describe("input schemas", () => {
  it("customer: only name + source are required; strips unknown/privileged keys (no mass assignment)", () => {
    expect(
      customerSchema.parse({
        name: " Asha ",
        sourceId: T1,
        user_id: "x",
        userId: "y",
        created_by: "z",
        id: "i",
      }),
    ).toEqual({
      name: "Asha",
      sourceId: T1,
      // absent optional contact / identity fields are stored as null on create
      phone: null,
      email: null,
      gst: null,
      aadhaar: null,
      pan: null,
    });
    expect(customerSchema.safeParse({ name: "A" }).success).toBe(false);
    expect(customerSchema.safeParse({ name: "A", sourceId: "Website" }).success).toBe(false); // free-text source rejected
    expect(customerSchema.safeParse({ name: "", sourceId: T1 }).success).toBe(false);
    expect(customerSchema.safeParse({ name: "A", sourceId: T1, email: "nope" }).success).toBe(
      false,
    );
    expect(
      customerSchema.safeParse({
        name: "Asha",
        sourceId: T1,
        email: "a@b.co",
        phone: null,
        gst: null,
        address: null,
      }).success,
    ).toBe(true);
    expect(customerSchema.safeParse({ name: "A", sourceId: T1, gst: "x".repeat(21) }).success).toBe(
      false,
    );
    expect(customerUpdateSchema.safeParse({}).success).toBe(false);
    expect(customerUpdateSchema.parse({ phone: "9876543210", user_id: "x" })).toEqual({
      phone: "9876543210",
    });
    expect(customerUpdateSchema.safeParse({ phone: "1" }).success).toBe(false); // 10-digit mobile (UAT)
  });
  it("list query and nominee schemas are bounded", () => {
    expect(customerListQuerySchema.parse({})).toEqual({ page: 1, limit: 25 });
    expect(customerListQuerySchema.safeParse({ source: "not-a-uuid" }).success).toBe(false);
    expect(customerListQuerySchema.safeParse({ page: "0" }).success).toBe(false);
    expect(customerListQuerySchema.safeParse({ q: "x".repeat(61) }).success).toBe(false);
    expect(nomineeSchema.parse({ name: " Nina ", customer_id: "evil" })).toEqual({ name: "Nina", phone: null });
    expect(nomineeSchema.safeParse({ name: "" }).success).toBe(false);
  });
});

describe("customer / KYC API gating (mocked session)", () => {
  const g = (v: boolean, a: boolean, e: boolean, d: boolean, scope = "all") => ({
    module_key: "customers",
    can_view: v,
    can_add: a,
    can_edit: e,
    can_delete: d,
    data_scope: scope,
  });
  const session = (grants: object[], over: { isSystem?: boolean; mustChange?: boolean } = {}) => ({
    status: "ok",
    session: {
      authUserId: "u",
      userId: "t",
      fullName: "T",
      role: { id: "r", name: "R", panel: "admin", isSystem: over.isSystem ?? false },
      mustChangePassword: over.mustChange ?? false,
      access: buildAccess(over.isSystem ?? false, grants as never, []),
      timeoutMinutes: 30,
      db: {} as never,
    },
  });
  const req = (
    method: string,
    url: string,
    body?: BodyInit,
    headers: Record<string, string> = {},
  ) =>
    new NextRequest(`http://localhost:3000${url}`, {
      method,
      headers: { host: "localhost:3000", origin: "http://localhost:3000", ...headers },
      body,
    });
  const ctx = (p: Record<string, string>) => ({ params: Promise.resolve(p) });
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  it("upload needs the ADD permission: view/edit-only users get 403 before the body is read", async () => {
    const { POST } = await import("@/app/api/v1/customers/[id]/documents/route");
    for (const grants of [[g(true, false, false, false)], [g(true, false, true, false)]]) {
      state.current = session(grants);
      const f = new FormData();
      f.set("file", new File([PDF], "a.pdf", { type: "application/pdf" }));
      f.set("documentTypeId", T1);
      const res = await POST(
        req("POST", `/api/v1/customers/${C1}/documents`, f, { "content-length": "200" }),
        ctx({ id: C1 }),
      );
      expect(res.status).toBe(403);
    }
  });
  it("upload input is validated before any storage/database work: length required, size cap, uuid, file, type id", async () => {
    const { POST } = await import("@/app/api/v1/customers/[id]/documents/route");
    state.current = session([g(true, true, true, false)]);
    const form = (file?: File, type?: string) => {
      const f = new FormData();
      if (file) f.set("file", file);
      if (type) f.set("documentTypeId", type);
      return f;
    };
    const file = new File([PDF], "a.pdf", { type: "application/pdf" });
    expect(
      (
        await POST(
          req("POST", `/api/v1/customers/${C1}/documents`, form(file, T1)),
          ctx({ id: C1 }),
        )
      ).status,
    ).toBe(411); // no content-length
    expect(
      (
        await POST(
          req("POST", `/api/v1/customers/${C1}/documents`, form(file, T1), {
            "content-length": String(KYC_MAX_BYTES + 600_000),
          }),
          ctx({ id: C1 }),
        )
      ).status,
    ).toBe(413);
    expect(
      (
        await POST(
          req("POST", `/api/v1/customers/not-a-uuid/documents`, form(file, T1), {
            "content-length": "300",
          }),
          ctx({ id: "not-a-uuid" }),
        )
      ).status,
    ).toBe(404);
    const noFile = await POST(
      req("POST", `/api/v1/customers/${C1}/documents`, form(undefined, T1), {
        "content-length": "300",
      }),
      ctx({ id: C1 }),
    );
    expect(noFile.status).toBe(422);
    expect((await noFile.json()).error.fields.file).toBeDefined();
    const noType = await POST(
      req("POST", `/api/v1/customers/${C1}/documents`, form(file, "free text type"), {
        "content-length": "300",
      }),
      ctx({ id: C1 }),
    );
    expect(noType.status).toBe(422);
    expect((await noType.json()).error.fields.documentTypeId).toBeDefined();
  });
  it("document access: needs view; malformed ids are 404; forced-password-change users are blocked; anonymous is 401", async () => {
    const { GET } = await import("@/app/api/v1/customers/[id]/documents/[docId]/access/route");
    state.current = session([g(false, true, true, true)]);
    expect((await GET(req("GET", "/x"), ctx({ id: C1, docId: D1 }))).status).toBe(403);
    state.current = session([g(true, false, false, false)]);
    expect((await GET(req("GET", "/x"), ctx({ id: C1, docId: "../../etc/passwd" }))).status).toBe(
      404,
    );
    expect((await GET(req("GET", "/x"), ctx({ id: "zz", docId: D1 }))).status).toBe(404);
    state.current = session([g(true, false, false, false)], { mustChange: true });
    expect(
      (await (await GET(req("GET", "/x"), ctx({ id: C1, docId: D1 }))).json()).error.code,
    ).toBe("PASSWORD_CHANGE_REQUIRED");
    state.current = { status: "anonymous" };
    expect((await GET(req("GET", "/x"), ctx({ id: C1, docId: D1 }))).status).toBe(401);
  });
  it("customer create/edit/nominee/list authorisation and validation", async () => {
    const list = await import("@/app/api/v1/customers/route");
    const one = await import("@/app/api/v1/customers/[id]/route");
    const nom = await import("@/app/api/v1/customers/[id]/nominees/route");
    const nomOne = await import("@/app/api/v1/customers/[id]/nominees/[nid]/route");
    const json = (m: string, u: string, b: unknown) =>
      req(m, u, JSON.stringify(b), { "content-type": "application/json" });
    state.current = session([g(true, false, false, false)]);
    expect(
      (await list.POST(json("POST", "/api/v1/customers", { name: "A", sourceId: T1 }), ctx({})))
        .status,
    ).toBe(403);
    expect(
      (await one.PATCH(json("PATCH", `/api/v1/customers/${C1}`, { phone: "1" }), ctx({ id: C1 })))
        .status,
    ).toBe(403);
    expect(
      (
        await nom.POST(
          json("POST", `/api/v1/customers/${C1}/nominees`, { name: "N" }),
          ctx({ id: C1 }),
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await nomOne.PATCH(
          json("PATCH", `/api/v1/customers/${C1}/nominees/${D1}`, { name: "N" }),
          ctx({ id: C1, nid: D1 }),
        )
      ).status,
    ).toBe(403);
    state.current = session([g(true, true, true, false)]);
    const bad = await list.POST(
      json("POST", "/api/v1/customers", { name: "A", sourceId: "Website" }),
      ctx({}),
    );
    expect(bad.status).toBe(422);
    expect((await list.GET(req("GET", "/api/v1/customers?page=0"), ctx({}))).status).toBe(422);
    expect(
      (await list.GET(req("GET", "/api/v1/customers?source=not-a-uuid"), ctx({}))).status,
    ).toBe(422);
    expect(
      (await one.PATCH(json("PATCH", `/api/v1/customers/${C1}`, {}), ctx({ id: C1 }))).status,
    ).toBe(422);
    expect((await one.GET(req("GET", "/x"), ctx({ id: "not-a-uuid" }))).status).toBe(404);
  });
  it("only a Super Admin can link a customer login; there is no customer DELETE and no document PATCH/DELETE route", async () => {
    const link = await import("@/app/api/v1/customers/[id]/login-user/route");
    const body = JSON.stringify({ userId: C1 });
    state.current = session([g(true, true, true, true)]);
    expect(
      (
        await link.PUT(
          req("PUT", "/x", body, { "content-type": "application/json" }),
          ctx({ id: C1 }),
        )
      ).status,
    ).toBe(403);
    state.current = session([], { isSystem: true });
    expect(
      (
        await link.PUT(
          req("PUT", "/x", JSON.stringify({ userId: "not-a-uuid" }), {
            "content-type": "application/json",
          }),
          ctx({ id: C1 }),
        )
      ).status,
    ).toBe(422);
    const one = (await import("@/app/api/v1/customers/[id]/route")) as Record<string, unknown>;
    const docs = (await import("@/app/api/v1/customers/[id]/documents/route")) as Record<
      string,
      unknown
    >;
    expect(one.DELETE).toBeUndefined();
    expect(docs.DELETE).toBeUndefined();
    expect(docs.PATCH).toBeUndefined();
  });
});
