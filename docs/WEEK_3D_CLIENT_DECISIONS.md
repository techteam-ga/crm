# SIGNATURE CRM — Cancellation & Refund: your decisions, and the few points still open

**Status:** your answers to the first ten questions are recorded below and are treated as final. We will not ask them again. This sheet also lists how we understood your wording (please tell us if any is wrong) and **a short list of questions that are still genuinely needed**.

> **Later status (2026-10-06, Week 3 closure):** 3D-D was built and hosted-validated after Q2 and Q3 were answered. The default-in-use questions (Q1, Q4–Q10) are now tracked in `CLIENT_DECISIONS_REQUIRED.md` section B5. The late gateway-success item formerly written as CD-17 is now CD-23. The line above is the status when this note was written and is kept as history. Current status: `WEEK_3_CLOSURE_REGISTER.md`.
**How to answer:** reply with the question number and your choice, for example `Q2: Option A`. Anything you do not answer keeps the "we will build it this way" default shown, which can still be changed later.

---

## PART 1 — Your decisions (recorded)

| # | Your decision | How the system will behave |
|---|---|---|
| 1 | **Only the Super Admin** can cancel | Nobody else (Accounts, Sales Admin, Management, Advisor, Investor, Customer) can start, approve or complete a cancellation. This is fixed and cannot be handed to another role from the permissions screen. |
| 2 | **Reserved and Booked** bookings can be cancelled | Both are supported. A reservation that has no payment simply has nothing to refund. |
| 3 | Plot becomes **Available** only when the whole process is **completed and approved**; no waiting period | The plot stays as it is until the final "Cancel & Release" step. After that it is Available and can be booked again immediately. |
| 4 | A **Red EMI approval only allows** cancellation | It does not cancel, release the plot or create a refund. The Super Admin then separately presses **Cancel & Release**, which is recorded. |
| 5 | **Commission** deduction is typed in until the Commission module exists | The Super Admin enters the amount and a reason. The system does not look up or change any commission record. |
| 6 | **GST** where applicable, **no fixed rate** | Each cancellation records its own GST details (rate and base amount if used, and the final GST deducted). No rate is built in, and later changes never alter old cases. |
| 7 | **Several government fees** allowed | Each fee has an amount, a mandatory description and, where applicable, a supporting reference. They are stored one by one and added up for the refund. |
| 8 | **Several other deductions** allowed | Each has an amount and a mandatory reason. No categories are invented. |
| 9 | If deductions are **more than the amount paid** | No negative refund and no debt. The case is put **On Hold for manual review** by the Super Admin. |
| 10 | The refund can be **paid in parts**, needs **Super Admin approval**, is **manual** — parts are recorded by the Super Admin **or Accounts** (Q2, final) and each creates a ledger **Debit** (Q3, final) | Every part belongs to the same refund. The system shows approved amount, paid so far, remaining and status, and never allows payments above the approved amount. No online/Razorpay refund. |
| — | You require a **complete audit trail** | Everything you listed is stored permanently and cannot be edited: who started it, who approved it, dates and times, reason, commission and its reason, GST details, every government fee and other deduction with reasons, the amount paid, the refund, any hold, refund approval, every part payment, booking and plot status, who pressed Cancel & Release, and the Red EMI approval it came from. |

**The refund formula:** Refund = Amount paid − Commission − GST − Government fees − Other deductions.
**"Amount paid"** = every successful payment recorded for that booking (manual entries and confirmed online payments). Online attempts that failed, are pending or need review are not counted. Booking price, outstanding and the EMI total are **not** used.

---

## PART 2 — How we understood your wording (please correct us if wrong)

1. **One approval or two?** We understood one Super Admin approval covers both the cancellation and the refund amount; "Cancel & Release" is then a separate action. *(Question Q1)*
2. **On hold:** while a case is on hold the booking is **not** cancelled and the plot is **not** released. The only way out is to withdraw the case (with a reason) and open a corrected one.
3. **Paying the refund:** parts can be paid only **after** Cancel & Release is done.
4. **Payments while a cancellation is open:** payments are not blocked. If the amount paid changes after the case was prepared, the case must be withdrawn and prepared again before it can be approved or completed.
5. **Commission reason:** compulsory whenever a commission amount is deducted.
6. **A rejected or abandoned case** is recorded as "withdrawn" with a reason; a new case can then be opened.
7. **Red EMI:** one Red approval can back only one live case.

---

## PART 3 — Questions that are still needed (short list)

**P0 (blocks building a specific part)**

### Q2 — Who may record each refund payment?  **FINAL CLIENT DECISION: Super Admin AND Accounts**
The refund is approved by the Super Admin. A part of it may then be recorded as paid by the **Super Admin and by Accounts**. Every other role (Management, Sales Admin, Advisor, Investor, Customer) cannot. In the system this is an explicit, grantable permission (`cancellation.record_refund`, granted to Accounts by default; the Super Admin has it implicitly), enforced by the database, never inferred from being able to see the screen.
*Affects:* the refund-payment screen and function (built in 3D-D).

**P1 (we can start; please answer before real use)**

### Q1 — One approval or two?
- Option A: **One** Super Admin approval for the cancellation and the refund amount *(our default)*
- Option B: **Two** separate approvals (one for cancellation, one for the refund)

### Q3 — Customer ledger when a refund is paid  **FINAL CLIENT DECISION: Yes, a Debit**
Every successfully recorded refund payment creates a **Debit** entry in the customer ledger, so the refunded amount is reflected. The existing ledger is extended (no second ledger); existing payment Credits are not touched. A refund is **not** an incoming payment: no payment row and no receipt are created.

### Q4 — Cancellation reason
- Option A: free text, compulsory *(our default)*
- Option B: choose from a list you provide
- Option C: both

### Q5 — GST
- Option A: the Super Admin **types the final GST amount** (rate and base amount are optional notes) *(our default; it avoids guessing a rounding rule)*
- Option B: the system calculates GST from the rate and base amount you type (please also tell us how to round)
- Option C: both, with a recorded reason when the typed amount differs

### Q6 — Government-fee supporting reference
- Option A: optional, only where applicable *(our default, as you said)*
- Option B: compulsory for every fee

### Q8 — What can the Super Admin do when a case is on hold?
- Option A: only withdraw it and open a corrected one *(our default)*
- Option B: something else (tell us, for example approve a refund of zero)

### Q9 — Online payment still in progress when cancelling
For safety we are applying this rule until you confirm: **Cancel & Release is blocked while an online payment for that booking is started but not yet confirmed or failed.** A payment that needs review ALSO blocks Cancel & Release until it is reconciled (client decision); it is shown to the Super Admin and never recorded automatically.
- Option A: keep the block *(current interim rule)*
- Option B: only show a warning
(A payment that arrives after cancellation is kept aside for review and is never recorded automatically.)

**P2 (can wait)**

### Q7 — Wording for EMI instalments after cancellation
We keep every instalment as history and show them as **"Closed — booking cancelled"**, no longer counted as overdue. Another wording?

### Q10 — Details recorded for each refund part
We record the amount, the date and a bank/transfer reference. Anything else?

*(Not asked now, noted for later: a cancellation letter or refund receipt PDF is not in the agreement and is not planned; showing refund status to customers in their portal.)*

---

## What happens next
3D-A, 3D-B and 3D-C are built and verified on the hosted test system. With Q2 and Q3 answered, **3D-D (refund payments)** is built locally (not yet pushed to hosted). Remaining open questions are Q1, Q4, Q5, Q6, Q8 (defaults in use) and Q7, Q10 (wording / extra refund-part fields: none are collected beyond amount, date and an optional reference).
