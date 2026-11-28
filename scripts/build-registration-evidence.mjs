// Builds test-evidence/registration-screenshots/ from the Playwright run (playwright.onboarding.config.ts):
// one folder per screen size with numbered, captioned screenshots, a README table and an offline index.html gallery.
//   npx playwright test -c playwright.onboarding.config.ts && node scripts/build-registration-evidence.mjs
import { copyFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

const SRC = "test-evidence/onboarding/screens";
const DST = "test-evidence/registration-screenshots";
const VIEWS = [
  ["desktop-1280", "1-desktop-1280px", "Desktop 1280"],
  ["tablet-768", "2-tablet-768px", "Tablet 768"],
  ["mobile-375", "3-mobile-375px", "Mobile 375"],
];
const STEPS = [
  ["J1-join-step1-code-from-link", "Join — Share Link opened: Sponsor Code pre-filled, verified and locked"],
  ["J2-join-invalid-code", "Join — invalid Sponsor Code in the link: error, Continue disabled"],
  ["J3-join-manual-code", "Join — code typed by hand: upper-cased and verified"],
  ["J4-join-step2-errors", "Join step 2 — invalid mobile and email are flagged"],
  ["J4-join-step2-valid", "Join step 2 — valid details; Back keeps the values"],
  ["J5-join-step3-errors", "Join step 3 — bad User ID, short / mismatched password"],
  ["J5-join-step3-valid", "Join step 3 — valid User ID and password"],
  ["J6-join-before-submit", "Join — complete form just before Submit"],
  ["J6-join-success", "Join — success: shows the chosen User ID and Sign-in button"],
  ["J6-login-after-join", "Login page reached from the success screen (new-associate hint)"],
  ["J7-join-userid-taken", "Join — server says User ID taken: back on step 3 with the error"],
  ["J8-join-duplicate-mobile", "Join — server says mobile already used: back on step 2"],
  ["J9-join-weak-password", "Join — server password policy refusal shown on step 3"],
  ["J10-login-page-hint", "Login page via 'Already applied? Sign in'"],
  ["A1-application-waiting", "Applicant signed in — Waiting for approval (timeline)"],
  ["A2-application-rejected", "Applicant signed in — Not approved, reason shown"],
  ["A3-profile-empty", "Approved applicant — Complete Profile form (empty, submit disabled)"],
  ["A3-profile-validation-errors", "Complete Profile — invalid PAN / Aadhaar / PIN flagged"],
  ["A3-profile-complete-ready", "Complete Profile — all details + 4 documents uploaded, ready to submit"],
  ["A4-profile-upload-refused", "Complete Profile — refused upload shows the reason"],
  ["A5-profile-fee-missing", "Complete Profile with joining fee — fee details missing, submit disabled"],
  ["A5-profile-fee-ready", "Complete Profile with joining fee — fee entered, ready"],
  ["A6-profile-server-refusal", "Complete Profile — server refusal on submit shown"],
  ["T1-team-pending-requests", "Sponsor's My Team — Pending join requests list"],
  ["T1-approve-dialog", "Sponsor — Approve confirmation dialog"],
  ["T1-approved", "Sponsor — request approved message"],
  ["T2-reject-dialog", "Sponsor — Reject dialog with reason"],
  ["T2-rejected", "Sponsor — request rejected message"],
  ["T3-decide-refused", "Sponsor — server refusal (already decided) shown"],
  ["T4-team-pending-readonly", "Viewer without approval rights — requests shown, no buttons"],
  ["T5-associate-pending-sponsor", "Associate profile — sponsor sees Approve / Reject"],
  ["T6-associate-onboarding-card", "Associate profile — Registration profile card (Aadhaar / bank masked)"],
  ["B1-popup-opened-after-approve", "After Approve (staff) — 'Assign a booking' pop-up opens: project + available plots"],
  ["B1-popup-filled", "Pop-up — plot A-102 chosen (rate prefilled), new customer, discount, Full Payment"],
  ["B1-booking-assigned", "Pop-up — booking saved with the new associate as the selling associate"],
  ["B2-popup-existing-customer", "Pop-up — existing customer chosen, EMI plan"],
  ["B3-skipped", "Pop-up — Skip for now: approved, nothing booked"],
  ["B4-step-failed", "Pop-up — confirm step failed: customer locked, safe to retry"],
  ["B4-retry-succeeded", "Pop-up — retry succeeded without creating anything twice"],
  ["B5-no-available-plots", "Pop-up — project with no free plots: empty state, Save disabled"],
  ["B6-associate-profile-popup", "Associate profile — staff Approve opens the same pop-up"],
  ["B7-sponsor-no-popup", "Sponsor approves (no full booking access) — no booking pop-up"],
];

rmSync(DST, { recursive: true, force: true });
const missing = [];
let copied = 0;
for (const [v, folder] of VIEWS) {
  mkdirSync(path.join(DST, folder), { recursive: true });
  STEPS.forEach(([name], i) => {
    const src = path.join(SRC, v, `${name}.png`);
    if (!existsSync(src)) return missing.push(src);
    copyFileSync(src, path.join(DST, folder, `${String(i + 1).padStart(2, "0")}-${name}.png`));
    copied += 1;
  });
}

const num = (i) => String(i + 1).padStart(2, "0");
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
writeFileSync(
  path.join(DST, "README.md"),
  [
    "# Associate registration — screenshot evidence",
    "",
    "Playwright run: `npx playwright test -c playwright.onboarding.config.ts` (Chrome; every case at 1280 / 768 / 375 px).",
    "Public pages (/join, /login) are the real pages with the server answers simulated; signed-in screens use preview fixtures.",
    "Open `index.html` in a browser to see every screenshot with its caption. Full report: `../onboarding/report/index.html`.",
    "Rebuild this folder: `node scripts/build-registration-evidence.mjs`.",
    "",
    "| # | File | What it shows |",
    "|---|---|---|",
    ...STEPS.map(([n, c], i) => `| ${num(i)} | \`${num(i)}-${n}.png\` | ${c} |`),
    "",
    `Folders: \`1-desktop-1280px/\`, \`2-tablet-768px/\`, \`3-mobile-375px/\` — the same ${STEPS.length} files in each.`,
    "",
  ].join("\n"),
);

const sections = STEPS.map(([n, c], i) => {
  const figs = VIEWS.map(
    ([, f, label]) =>
      `<figure><figcaption>${label}</figcaption><a href="${f}/${num(i)}-${n}.png" target="_blank"><img loading="lazy" src="${f}/${num(i)}-${n}.png" alt="${esc(c)} — ${label}"></a></figure>`,
  ).join("");
  return `<section id="s${num(i)}"><h2>${num(i)}. ${esc(c)}</h2><p class="f">${n}</p><div class="g">${figs}</div></section>`;
}).join("");
const toc = STEPS.map(([, c], i) => `<li><a href="#s${num(i)}">${num(i)}. ${esc(c)}</a></li>`).join("");
writeFileSync(
  path.join(DST, "index.html"),
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Registration Screenshots</title><style>
body{font-family:Inter,system-ui,Segoe UI,Roboto,Arial,sans-serif;background:#F7F8F4;color:#1F2937;margin:0;padding:24px 16px}
h1{font-size:24px;margin:0 0 4px}.sub{color:#6B7280;margin:0 0 16px}
ol{columns:2;font-size:13px;padding-left:20px}@media(max-width:700px){ol{columns:1}}
section{background:#fff;border-radius:12px;box-shadow:0 1px 3px rgba(0,0,0,.08);padding:16px;margin:16px 0}
h2{font-size:16px;margin:0}.f{color:#6B7280;font-size:12px;margin:2px 0 12px;font-family:monospace}
.g{display:grid;grid-template-columns:2fr 1.3fr .7fr;gap:12px;align-items:start}@media(max-width:900px){.g{grid-template-columns:1fr}}
figure{margin:0}figcaption{font-size:12px;font-weight:600;color:#1F6F54;margin-bottom:4px}
img{width:100%;border:1px solid #E5E7EB;border-radius:8px;display:block}
</style></head><body><h1>Associate registration — screenshot evidence</h1>
<p class="sub">${STEPS.length} steps × 3 screen sizes (${copied} screenshots). Playwright, Chrome. Click any image to open it full size.</p>
<ol>${toc}</ol>${sections}</body></html>`,
);
console.log(`copied ${copied} screenshots into ${DST}; missing: ${missing.length ? missing.join(", ") : "none"}`);
if (missing.length) process.exitCode = 1;
