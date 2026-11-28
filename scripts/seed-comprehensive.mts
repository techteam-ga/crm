/**
 * Idempotent comprehensive seed script for a real Supabase stack (local CLI or staging with ALLOW_REMOTE_SEED=1).
 *
 * Responsibilities:
 *  1. Create all 29 GoTrue auth.users accounts via Admin API using SEED_USER_PASSWORD (never hardcoded).
 *  2. Optionally execute the four idempotent SQL layers via `psql` when DATABASE_URL is provided (comprehensive_seed.sql, sales_team_seed.sql,
 *     finance_spread_seed.sql, finance_extras_seed.sql - the last one skips any object that does not exist yet). Remote hosts need ALLOW_REMOTE_SEED=1.
 *  3. Upload real binary sample KYC files (PDF, JPEG, PNG) to private bucket `kyc-documents` and real pdf-lib Money Receipt PDFs
 *     to private bucket `receipts`, matching the paths recorded in `customer_documents` and `receipt_documents`.
 *
 * Run:
 *   npm run db:seed:comprehensive
 */

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { PDFDocument, rgb, StandardFonts } from "pdf-lib";

type SeedAuthUser = {
  id: string;
  userId: string;
  fullName: string;
};

const SEED_USERS: SeedAuthUser[] = [
  {
    id: "20000000-0000-4000-8000-000000000001",
    userId: "seed.super.admin",
    fullName: "Aditi Rao (Super Admin)",
  },
  {
    id: "20000000-0000-4000-8000-000000000002",
    userId: "seed.super.backup",
    fullName: "Karan Mehta (Backup Super Admin)",
  },
  {
    id: "20000000-0000-4000-8000-000000000003",
    userId: "seed.mgmt",
    fullName: "Sandeep Kulkarni (Management)",
  },
  {
    id: "20000000-0000-4000-8000-000000000004",
    userId: "seed.accounts",
    fullName: "Meenakshi Iyer (Accounts)",
  },
  {
    id: "20000000-0000-4000-8000-000000000005",
    userId: "seed.sales.admin",
    fullName: "Vikramaditya Sen (Sales Admin)",
  },
  {
    id: "20000000-0000-4000-8000-000000000006",
    userId: "seed.delegated.admin",
    fullName: "Nisha Kapoor (Delegated Admin)",
  },
  {
    id: "20000000-0000-4000-8000-000000000007",
    userId: "seed.viewer.auditor",
    fullName: "Harish Menon (Auditor)",
  },
  {
    id: "20000000-0000-4000-8000-000000000008",
    userId: "seed.advisor.lead",
    fullName: "Aarav Sharma (CBP Advisor)",
  },
  {
    id: "20000000-0000-4000-8000-000000000009",
    userId: "seed.advisor.mid",
    fullName: "Rohan Verma (BM Advisor)",
  },
  {
    id: "20000000-0000-4000-8000-000000000010",
    userId: "seed.advisor.unlinked",
    fullName: "Tarun Bose (Unlinked Advisor)",
  },
  {
    id: "20000000-0000-4000-8000-000000000011",
    userId: "seed.advisor.frozen",
    fullName: "Deepak Bansal (Frozen Link Advisor)",
  },
  {
    id: "20000000-0000-4000-8000-000000000012",
    userId: "seed.customer.active",
    fullName: "Raghavendra Hegde (Customer)",
  },
  {
    id: "20000000-0000-4000-8000-000000000013",
    userId: "seed.customer.unlinked",
    fullName: "Pooja Bhatt (Unlinked Customer)",
  },
  {
    id: "20000000-0000-4000-8000-000000000014",
    userId: "seed.investor",
    fullName: "Arvind Singhania (Investor)",
  },
  {
    id: "20000000-0000-4000-8000-000000000015",
    userId: "seed.investor.bookings",
    fullName: "Devika Oberoi (Investor+Bookings)",
  },
  {
    id: "20000000-0000-4000-8000-000000000016",
    userId: "seed.user.mustchange",
    fullName: "Fresh Hire (Must Change Password)",
  },
  {
    id: "20000000-0000-4000-8000-000000000017",
    userId: "seed.user.locked",
    fullName: "Locked User (5 Failures)",
  },
  {
    id: "20000000-0000-4000-8000-000000000018",
    userId: "seed.user.lockexpired",
    fullName: "Expired Lock User (Auto-Unlocks)",
  },
  {
    id: "20000000-0000-4000-8000-000000000019",
    userId: "seed.user.warned",
    fullName: "Warned Advisor (3 Failures)",
  },
  {
    id: "20000000-0000-4000-8000-000000000020",
    userId: "seed.user.inactive",
    fullName: "Former Staff (Deactivated)",
  },
  {
    id: "20000000-0000-4000-8000-000000000021",
    userId: "seed.user.inactiverole",
    fullName: "Legacy Trainee (Inactive Role)",
  },
  // Created by supabase/seeds/sales_team_seed.sql (PA / SPA advisor logins)
  {
    id: "20000000-0000-4000-8000-000000000022",
    userId: "seed.advisor.pa",
    fullName: "ZZ-SALES Tarun PA (Advisor)",
  },
  {
    id: "20000000-0000-4000-8000-000000000023",
    userId: "seed.advisor.spa",
    fullName: "ZZ-SALES Sunita SPA (Advisor)",
  },
  // Created by supabase/seeds/finance_spread_seed.sql (one advisor login per rank + a second portal customer)
  {
    id: "20000000-0000-4000-8000-000000000024",
    userId: "seed.advisor.tm",
    fullName: "ZZ-FIN Tara TM (Advisor)",
  },
  {
    id: "20000000-0000-4000-8000-000000000025",
    userId: "seed.advisor.agm",
    fullName: "ZZ-FIN Abhay AGM (Advisor)",
  },
  {
    id: "20000000-0000-4000-8000-000000000026",
    userId: "seed.advisor.rbm",
    fullName: "ZZ-FIN Rhea RBM (Advisor)",
  },
  {
    id: "20000000-0000-4000-8000-000000000027",
    userId: "seed.advisor.zbm",
    fullName: "ZZ-FIN Zubin ZBM (Advisor)",
  },
  {
    id: "20000000-0000-4000-8000-000000000028",
    userId: "seed.advisor.ebp",
    fullName: "ZZ-FIN Elena EBP (Advisor)",
  },
  {
    id: "20000000-0000-4000-8000-000000000029",
    userId: "seed.customer.b",
    fullName: "ZZ-FIN Customer B (Portal)",
  },
];

/** SQL layers, applied in this order (each file is idempotent and has its own marker; the optional extras skip any missing object). */
const SEED_SQL_FILES = [
  "comprehensive_seed.sql",
  "sales_team_seed.sql",
  "finance_spread_seed.sql",
  "finance_extras_seed.sql",
];

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]", "host.docker.internal"]);

// Minimal valid 1x1 PNG
const SAMPLE_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  "base64",
);

// Minimal valid 1x1 JPEG
const SAMPLE_JPEG = Buffer.from(
  "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=",
  "base64",
);

function fail(message: string): never {
  console.error(`Error: ${message}`);
  process.exit(1);
}

function sha256Hex(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

async function buildSamplePdf(title: string, lines: string[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(title.slice(0, 120));
  doc.setProducer("SIGNATURE Real Estate CRM");
  doc.setCreator("SIGNATURE Real Estate CRM Seed CLI");

  const page = doc.addPage([595.28, 841.89]);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const regular = await doc.embedFont(StandardFonts.Helvetica);

  page.drawRectangle({
    x: 0,
    y: 770,
    width: 595.28,
    height: 71.89,
    color: rgb(18 / 255, 55 / 255, 42 / 255),
  });
  page.drawText("SIGNATURE REAL ESTATE CRM", {
    x: 40,
    y: 805,
    size: 16,
    font: bold,
    color: rgb(212 / 255, 175 / 255, 55 / 255),
  });
  page.drawText(title.replace(/[^\x20-\x7e]/g, "?"), {
    x: 40,
    y: 735,
    size: 14,
    font: bold,
    color: rgb(31 / 255, 41 / 255, 55 / 255),
  });

  let y = 700;
  for (const line of lines) {
    page.drawText(line.replace(/[^\x20-\x7e]/g, "?"), {
      x: 40,
      y,
      size: 11,
      font: regular,
      color: rgb(55 / 255, 65 / 255, 81 / 255),
    });
    y -= 20;
  }

  return doc.save();
}

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const password = process.env.SEED_USER_PASSWORD;

  if (!url || !serviceKey) {
    fail("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set.");
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(url);
  } catch {
    fail("NEXT_PUBLIC_SUPABASE_URL is not a valid URL.");
  }

  if (!LOCAL_HOSTS.has(parsedUrl.hostname) && process.env.ALLOW_REMOTE_SEED !== "1") {
    fail(`Refusing to seed non-local host '${parsedUrl.hostname}' without ALLOW_REMOTE_SEED=1.`);
  }

  if (!password || password.length < 8) {
    fail("SEED_USER_PASSWORD must be set (min 8 chars; e.g. via .env.local).");
  }

  const admin = createClient(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  // 1. Ensure all GoTrue users exist
  console.log(`Ensuring ${SEED_USERS.length} GoTrue auth users...`);
  let createdAuth = 0;
  let existingAuth = 0;

  for (const u of SEED_USERS) {
    const email = `${u.userId}@users.signature.invalid`;
    const lookup = await admin.auth.admin.getUserById(u.id);
    if (lookup.data?.user) {
      existingAuth++;
      if (process.env.SEED_RESET_PASSWORDS === "1") {
        const { error: updErr } = await admin.auth.admin.updateUserById(u.id, { password });
        if (updErr) fail(`Failed updating password for ${u.userId}: ${updErr.message}`);
      }
      continue;
    }

    const { error } = await admin.auth.admin.createUser({
      id: u.id,
      email,
      password,
      email_confirm: true,
      user_metadata: { user_id: u.userId, full_name: u.fullName },
    });
    if (error) {
      fail(`Failed creating GoTrue user '${u.userId}': ${error.message}`);
    }
    createdAuth++;
  }
  console.log(`GoTrue users ready (${createdAuth} created, ${existingAuth} already existed).`);

  // 2. Check whether comprehensive_seed.sql data is loaded
  const seedDir = path.join(process.cwd(), "supabase", "seeds");
  const dbUrl = process.env.DATABASE_URL;
  if (dbUrl) {
    // the same remote-host refusal as for the Auth API: the SQL layers write hundreds of finance rows
    let dbHost = "";
    try {
      dbHost = new URL(dbUrl).hostname;
    } catch {
      fail("DATABASE_URL is not a valid URL.");
    }
    if (!LOCAL_HOSTS.has(dbHost) && process.env.ALLOW_REMOTE_SEED !== "1") {
      fail(`Refusing to seed non-local database host '${dbHost}' without ALLOW_REMOTE_SEED=1.`);
    }
  }

  const { data: markerUser, error: markerErr } = await admin
    .from("users")
    .select("id, user_id")
    .eq("user_id", "seed.super.admin")
    .maybeSingle();

  if (markerErr) {
    fail(`Failed checking public.users: ${markerErr.message}`);
  }

  if (dbUrl) {
    for (const file of SEED_SQL_FILES) {
      const sqlPath = path.join(seedDir, file);
      if (!fs.existsSync(sqlPath)) {
        console.log(`Skipping supabase/seeds/${file} (file not present).`);
        continue;
      }
      console.log(`Applying supabase/seeds/${file} via psql (idempotent)...`);
      execFileSync("psql", [dbUrl, "-v", "ON_ERROR_STOP=1", "-f", sqlPath], { stdio: "inherit" });
    }
  } else if (!markerUser) {
    console.log(
      [
        "",
        "CRM seed rows are not loaded yet. Auth accounts are ready.",
        "Next step: apply the SQL layers IN THIS ORDER (each is idempotent), e.g.",
        ...SEED_SQL_FILES.map(
          (f) => `  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/seeds/${f}`,
        ),
        "or paste them into the Supabase Studio SQL editor in that order. Then re-run `npm run db:seed:comprehensive`",
        "to upload real sample KYC files and Money Receipt PDFs to Storage (or set DATABASE_URL and re-run to do both).",
      ].join("\n"),
    );
    return;
  }

  // 3. Upload real binary sample KYC files into private `kyc-documents` bucket
  const { data: kycDocs, error: kycErr } = await admin
    .from("customer_documents")
    .select("id, customer_id, storage_path, original_filename, content_type");

  if (kycErr) {
    fail(`Failed reading customer_documents: ${kycErr.message}`);
  }

  let kycUploaded = 0;
  for (const doc of kycDocs ?? []) {
    let bytes: Uint8Array;
    if (doc.content_type === "image/png") {
      bytes = SAMPLE_PNG;
    } else if (doc.content_type === "image/jpeg") {
      bytes = SAMPLE_JPEG;
    } else {
      bytes = await buildSamplePdf(`KYC Document: ${doc.original_filename}`, [
        `Document ID: ${doc.id}`,
        `Customer ID: ${doc.customer_id}`,
        `Filename:    ${doc.original_filename}`,
        "Generated by SignatureCRM comprehensive seed CLI for QA verification.",
      ]);
    }

    const { error: upErr } = await admin.storage
      .from("kyc-documents")
      .upload(doc.storage_path, bytes, { contentType: doc.content_type, upsert: true });

    if (upErr) {
      fail(`Failed uploading KYC file '${doc.storage_path}': ${upErr.message}`);
    }
    kycUploaded++;
  }
  console.log(`Uploaded ${kycUploaded} sample KYC files to bucket 'kyc-documents'.`);

  // 4. Generate & upload real Money Receipt PDFs for seeded receipts
  const { data: receipts, error: rcptErr } = await admin
    .from("receipts")
    .select("id, customer_id, receipt_no, numbering_scheme, issued_at, amount, snapshot");

  if (rcptErr) {
    fail(`Failed reading receipts: ${rcptErr.message}`);
  }

  const { data: existingDocs, error: docsErr } = await admin
    .from("receipt_documents")
    .select("receipt_id, storage_path");

  if (docsErr) {
    fail(`Failed reading receipt_documents: ${docsErr.message}`);
  }

  const docPathByReceipt = new Map<string, string>(
    (existingDocs ?? []).map((d) => [d.receipt_id, d.storage_path]),
  );

  let rcptUploaded = 0;
  for (const r of receipts ?? []) {
    const snap = (r.snapshot ?? {}) as Record<string, unknown>;
    const pdfBytes = await buildSamplePdf(`MONEY RECEIPT - ${r.receipt_no}`, [
      `Receipt No:    ${r.receipt_no}`,
      `Scheme:        ${r.numbering_scheme}`,
      `Issued At:     ${r.issued_at}`,
      `Customer:      ${String(snap.customer ?? r.customer_id)}`,
      `Project / Plot:${String(snap.project ?? "-")} / ${String(snap.plot_no ?? "-")}`,
      `Payment Type:  ${String(snap.payment_type ?? "-")}`,
      `Payment Mode:  ${String(snap.payment_mode ?? "-")}`,
      `Amount (INR):  ${String(snap.amount ?? r.amount)}`,
      `Txn Ref:       ${String(snap.txn_ref ?? "-")}`,
      `Collected By:  ${String(snap.collected_by ?? "-")}`,
    ]);

    const storagePath = docPathByReceipt.get(r.id) ?? `receipts/${r.customer_id}/${r.id}.pdf`;

    const { error: upErr } = await admin.storage
      .from("receipts")
      .upload(storagePath, pdfBytes, { contentType: "application/pdf", upsert: true });

    if (upErr) {
      fail(`Failed uploading receipt PDF '${storagePath}': ${upErr.message}`);
    }

    if (!docPathByReceipt.has(r.id)) {
      const { error: regErr } = await admin.from("receipt_documents").insert({
        receipt_id: r.id,
        storage_path: storagePath,
        size_bytes: pdfBytes.byteLength,
        sha256: sha256Hex(pdfBytes),
      });
      if (regErr) {
        fail(`Failed registering receipt_document for ${r.receipt_no}: ${regErr.message}`);
      }
    }
    rcptUploaded++;
  }
  console.log(`Uploaded ${rcptUploaded} Money Receipt PDFs to bucket 'receipts'.`);
  console.log("Comprehensive Supabase seed complete.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
