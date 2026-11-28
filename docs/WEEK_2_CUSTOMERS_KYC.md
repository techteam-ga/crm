# Week 2 — Milestone 6: Customers & KYC

Status: **CODE COMPLETE for this milestone. NOT validated on a real Supabase stack — in particular Supabase Storage, signed URLs, the bucket's privacy and PostgREST behaviour have never run.** Everything below was verified on PGlite (SQL, RLS, triggers) and with unit tests that use fakes for Storage and the query builder; **fakes do not prove real Supabase Storage** (see §10). Booking, Reservation, Payments and everything later are **not** started.
Sources re-read: SRS v1.2 §9.3 (FR-CRM-001..006), §9.4 (CPT), §8 (Table 12/14: P08, P09, P10), §13 (architecture, Table 19/20), §14 (Customers API), §16 (SEC-04, SEC-05), §6 Table 9, §20 Open Items 10; Plan §4.2.

## 1. SRS requirement mapping
| Requirement / SRS text | Implementation | Notes |
|---|---|---|
| FR-CRM-001 Profile: contact details, KYC documents, nominee details, booking history, payment history, uploaded documents | `customers`, `nominees`, `customer_documents`; profile page (contact, nominees, KYC) | Booking and payment history are **not built** (Booking / Payments milestones); not shown as placeholders |
| FR-CRM-002 Search/filter by name, plot, project or associate (Derived) | search by **name** (also phone/email — a usability extension) and filter by **source** (Table 14 P08) | **plot / project / associate** filters need Bookings and Associates (later) — not possible yet |
| FR-CRM-003 GST optional, never blocks | `customers.gst` nullable, free text ≤ 20, no format check | GSTIN format not defined by the SRS |
| FR-CRM-004 KYC documents uploaded and viewed against a customer record (Derived) | upload (needs Add: "Upload KYC (Add)") and view/download via signed link (needs View) | append-only; see §6 |
| FR-CRM-005 Customer Source recorded for each customer (list in Masters) | `customers.source_id NOT NULL` → `master_items` (type `customer_source`, active only; enforced by trigger) | "shown on the dashboard" belongs to the dashboard (Week 5) |
| FR-CRM-006 Follow-ups | **Not built** | Open Item 10 — only "if confirmed" per the Plan |
| Table 20 `customers`: name, contact, gst (optional), source | see §2 | "contact" is not itemised by the SRS |
| Table 20 `customer_documents`: doc type, file | doc type = `document_type` master (client-pending, **empty**); file = private Storage object | |
| Table 20 `nominees`: nominee details → customer | `nominees` (name required; relationship, phone optional) | fields not defined by the SRS |
| §14 `GET/POST /customers`, `GET/PATCH /customers/{id}`, `POST /customers/{id}/documents` | all implemented, plus nominee, document list/access and login-link endpoints | `/customers/{id}/ledger` = Week 3 |
| SEC-05 KYC in private storage; time-limited signed links | private bucket `kyc-documents`; signed URL valid 60 s; every issue is audited | §5, §6 |
| SEC-04 customers see only their own records | RLS: `own` scope = the customer record linked to the caller's login | §4, §8 |
| FR-ROL-004 / FR-CPT-001 customer is a login user who can view own details | `customers.user_id` link (no credentials) | portal screens are Week 5; no Customers menu for the customer panel |
| Table 9 "Customer CRM": Super Admin Full, Management/Accounts View, Sales Admin Full, Advisor "Own customers", Customer "Own profile", Investor No | `customers` module released; seeded defaults unchanged | Advisor "own customers" cannot be evaluated yet — fails closed |
| Table 14 P08 buttons Add Customer (Add) · View · Edit (Edit) | implemented; **no Delete** | |
| Table 14 P09 buttons Edit · Upload KYC (Add) · Download; tabs Contact · KYC · Nominee · Bookings · Payments · Documents | Contact, Nominee, KYC/Documents sections | Bookings/Payments tabs belong to later milestones |

## 2. Schema (migration `20261011100000_customers_kyc.sql`)
**customers** — `id`, `name` (required, trimmed 1–120), `phone`, `email` (shape check), `address`, `gst` (all optional, trimmed, bounded), `source_id uuid NOT NULL → master_items (restrict)`, `user_id uuid UNIQUE → users (restrict)` (customer-login link), `created_by/updated_by`, timestamps. **No unique constraint on name, phone or email** (§3). No booking/payment/associate columns.
**nominees** — `id`, `customer_id → customers (restrict)`, `name` (required), `relationship`, `phone`, audit/timestamps.
**customer_documents** — `id`, `customer_id → customers (restrict)`, `document_type_id → master_items (restrict)`, `storage_path text UNIQUE` (internal key), `original_filename` (display only), `content_type` ∈ {pdf, jpeg, png}, `size_bytes > 0`, `sha256`, `created_by`, `created_at`. CHECK: `storage_path` must be `customers/<this customer's id>/<uuid>.(pdf|jpg|png)` — a forged or foreign key cannot be recorded. **Append-only**: no UPDATE/DELETE privilege and a trigger blocks both for every caller (incl. service role).
**customer_kyc_summary** — `security_invoker` view: document count and last upload per customer ("KYC summary"). There is **no "KYC complete/verified" status** (§6).
Triggers: `customers_guard` (active customer_source; customer-panel-only login link; Super-Admin-only linking), `customer_documents_guard` (active document_type; uploader = caller), `deny_document_change`, touch/stamp, audit (document audit **redacts** `storage_path`).
Storage: bucket `kyc-documents` created `public=false`, `file_size_limit` 5 MiB, MIME allowlist (only where the `storage` schema exists). `storage.objects` keeps default deny.

## 3. Identity and duplicates (client decision)
The SRS defines **no** uniqueness or duplicate rule. Therefore phone, email and name are **not** unique, no duplicate warning is shown, and nothing is merged or blocked. Search helps staff find an existing customer. (Tests prove two identical customers are accepted.) Open question in `CLIENT_DECISIONS_REQUIRED.md`.

## 4. Permissions and RLS (default deny; RLS on all new tables)
Module `customers` (Table 9). View = list/profile/documents/summary; **Add** = create customer *and* upload KYC (P09 "Upload KYC (Add)"); **Edit** = edit customer and add/edit nominees; Delete unused (nothing deletable).
| Data scope | Meaning today |
|---|---|
| `all` | every customer |
| `own` | **only the customer whose `user_id` is the caller's own login** (Customer "own profile"). A staff/Advisor role with `own` therefore sees **nothing** until the booking/associate relationship that defines "own customers" exists — fail closed, no guessing |
| `self_downline` | not evaluated — fail closed (no hierarchy exists) |
Inserts need `add` **and** scope `all`. Children (`nominees`, `customer_documents`, summary) inherit visibility from the parent through the caller's own RLS, so a customer login cannot read or write another customer's nominees/documents. Inactive/locked users and users of inactive roles see nothing. Super Admin keeps implicit access.

## 5. Storage architecture (SRS §13, SEC-05) — production design, unverified on a real stack
- **One private bucket**, `kyc-documents`. Never public; no permanent URL is stored or returned.
- **All Storage access is server-side** with the service-role client (`server/storage/kyc-storage.ts`), used only after the application has authorised the caller (RLS-checked metadata row). The browser never talks to Storage and never receives a key.
- **Upload:** browser → `POST /api/v1/customers/{id}/documents` (multipart) → validate → upload object with a **server-generated key** → insert metadata under the caller's JWT.
- **Access:** `GET …/documents/{docId}/access` → look up the document by **both** ids under RLS → write `customer_documents.accessed` audit row (ids only; fails closed) → `createSignedUrl(path, 60 s)` → returned once, never stored or logged.
- PostgreSQL stores only metadata and the internal key.

## 6. KYC rules — what the SRS does and does not say
- **Document types:** the SRS lists "document types" as a master (FR-SET-008) but gives **no values**. The `document_type` master stays **empty**; nothing (Aadhaar, PAN, …) is seeded. A document must reference an **active** `document_type` item (no free-text types). With none configured the UI shows a "not configured" state with uploads disabled, and the API answers `409 DOCUMENT_TYPES_NOT_CONFIGURED`.
- **Verification / approval:** BRD Fig. 5 shows a "KYC Verification" step but **no FR defines a mechanism or status** — not implemented, no invented workflow. Open question.
- **Replace / remove / update:** not defined → **not offered**; documents are append-only (a corrected scan is a new document). Open question.
- **Multiple documents per type / required set:** not defined → multiple allowed, none required.
- **Who can see KYC:** anyone who can view the customer (View + scope). The SRS has no separate KYC permission; the customer's own login would see its own record's documents (profile). Open question.
- **Technical safeguards (NOT client requirements; the SRS defines no size/type/extension policy):** PDF, JPEG or PNG only; ≤ 5 MiB; the content (magic bytes) decides the type and must agree with the declared type and extension; filename is display-only and sanitised; keys are `customers/<id>/<uuid>.<ext>`; executables, scripts, HTML, SVG, GIF, archives are rejected; content is not virus-scanned (no scanner exists).

## 7. API (`/api/v1`) — same-origin → session → active user/role → forced-password-change gate → permission → input validation → RLS → Storage
| Method · path | Permission |
|---|---|
| GET `/customers` (q, source, page; 25/page) · POST `/customers` | view · add |
| GET `/customers/form-options` | view (active sources and document types; types may be empty) |
| GET/PATCH `/customers/{id}` | view · edit (allow-listed fields) |
| PUT `/customers/{id}/login-user` | **Super Admin only** — link/unlink the customer's login (provisional, §8) |
| POST `/customers/{id}/nominees` · PATCH `/customers/{id}/nominees/{nid}` | edit (the nominee must belong to the customer in the path) |
| GET/POST `/customers/{id}/documents` | view · add (multipart `file` + `documentTypeId`; Content-Length required, ≤ 5 MB + overhead) |
| GET `/customers/{id}/documents/{docId}/access` | view (+ audit + 60 s signed link) |
No customer DELETE and no document PATCH/DELETE route exists. Malformed ids are 404; unknown/privileged fields (`user_id`, `created_by`, …) are stripped; free-text sources/types are rejected.

## 8. Customer ↔ login relationship
`customers.user_id` (nullable, unique, FK to `public.users`) identifies which application user *is* this customer; Supabase Auth stays the only credential store (no passwords, no duplicate accounts). A login is **never created automatically**; the SRS does not say when a customer receives a login (at creation? at booking?). **Provisional mechanism:** a Super Admin links an existing customer-panel user via `PUT /customers/{id}/login-user`; the database refuses non-customer-panel users and non-Super-Admin callers. Once linked, `own` scope gives that login read access to exactly that record. The workflow/timing is a client decision.

## 9. Audit
`customers.created|updated`, `nominees.created|updated`, `customer_documents.created` (storage key redacted), and the explicit `customer_documents.accessed` (customer and document ids only). No `*.deleted` events (nothing is deletable). Audit metadata never contains document contents, credentials, keys or signed URLs; the audit writer refuses metadata containing `url`/`path`/`token`/`password`-like keys. Note: customer rows contain personal data (name, phone, email, address, GST); audit before/after values for edits therefore contain it — visible only to audit viewers.

## 10. Storage/DB consistency (cannot share a transaction)
Order: validate everything → **upload object** → **insert metadata** → on insert failure **delete the object** (compensation). Failure modes: (a) upload fails → nothing exists; (b) insert fails → object removed; (c) removal also fails, or the process dies between upload and insert → an **orphan object with no row** (unreachable — no row means no access; logged as `ORPHAN_STORAGE_OBJECT <key>`; a reconciliation job listing objects without rows is a later task); (d) a row whose object was removed out-of-band → access returns 404 `FILE_UNAVAILABLE`; (e) replacement: not supported, so no partial-replacement state; (f) audit write fails on access → no link is issued.

## 11. Tests and their limits
PGlite (real SQL): schema/constraints, source & document-type validation, key-prefix CHECK, append-only, login-link guard, RLS for all seven roles + two customer logins, cross-customer isolation, audit redaction, bucket row. Unit (fakes): file sniffing/validation, filename and key safety, upload compensation, signed-access IDOR/audit/TTL, schemas, route gating. Playwright: layouts, dialogs, upload states. **None of these exercise real Supabase Storage, GoTrue or PostgREST.** The pending real-stack tests are in `tests/integration/real-stack.todo.test.ts` (15 new TODOs); `docs/REAL_SUPABASE_VALIDATION.md` remains **NOT PASSED**.

## 12. UI
`/customers` (list, search, source filter, KYC summary, Add Customer), `/customers/[id]` (profile, nominees, KYC upload and documents, edit via dialog; `?edit=1` opens it), Emerald Luxury components, empty/validation/error/upload states, responsive to 390 px. Advisors see "My Customers". Dev-only fixtures: `/dev-preview/{customers,customers-empty,customer-detail,customer-detail-no-doc-types,customer-detail-readonly}` (404 in production).
