# Signature — Real Estate CRM (BRD / SRS Specification)

> **Document Title:** Software Requirements Specification (SRS) — Final  
> **Software Name:** Signature (Signature Real Estate CRM) — *Building Better Tomorrow*  
> **Project Scope:** Plot Booking, Sales, Accounts, Associate Network & Investor Management System  
> **Version:** 1.2 (Final for sign-off)  
> **Date:** 30 September 2026  
> **Supersedes:** SRS v1.1 (28 September 2026). All v1.1 requirements are carried forward; the ones changed by the client's 30 September inputs are marked.  
> **Sources:** BRD v1.0 and the client's requirement note · Client meeting after the BRD · Client inputs of 30 Sept 2026 (software name, Commission Structure sheet, UI mockups and theme, EMI Red approval, investor sponsor commission) · v1.2 scope update (payment gateway, authentication, security, system design, APIs, server costing)  
> **Companion Document:** Signature — Phase-wise Development & Implementation Plan v1.0  
> **Status:** Submitted for client review and sign-off  

> **Source-of-truth statement:** Every requirement carries a Source tag (Section 2). Nothing is assumed silently: anything not yet decided is listed in Section 20 (Open Items). Example numbers shown on the client's mockups are sample data, not business figures.

---

## Table of Contents

1. [Introduction](#1-introduction)
2. [How to Read This Document](#2-how-to-read-this-document)
3. [Overall Description & Core Concept](#3-overall-description--core-concept)
4. [All Features — Module Index](#4-all-features--module-index)
5. [Rank, Commission & Promotion Structure](#5-rank-commission--promotion-structure)
6. [User Roles & Default Permission Matrix](#6-user-roles--default-permission-matrix)
7. [Authentication & Access Control](#7-authentication--access-control)
8. [Navigation, Pages, Tabs, Buttons & Dashboards](#8-navigation-pages-tabs-buttons--dashboards)
9. [Detailed Functional Requirements (Module-wise)](#9-detailed-functional-requirements-module-wise)
10. [Workflows & System Flowcharts](#10-workflows--system-flowcharts)
11. [User Use Cases](#11-user-use-cases)
12. [Worked Examples](#12-worked-examples)
13. [System Design](#13-system-design)
14. [API Specification (Feature-wise)](#14-api-specification-feature-wise)
15. [Notification Design](#15-notification-design)
16. [Security](#16-security)
17. [UI Design System — Emerald Luxury Theme](#17-ui-design-system--emerald-luxury-theme)
18. [Non-Functional Requirements](#18-non-functional-requirements)
19. [Out of Scope (Current Phase)](#19-out-of-scope-current-phase)
20. [Open Items — To Be Finalized](#20-open-items--to-be-finalized)
21. [Assumptions & Dependencies](#21-assumptions--dependencies)
22. [Server Setup, Free Tier & Costing Comparison](#22-server-setup-free-tier--costing-comparison)
23. [Appendix A — Requirement ID Index](#23-appendix-a--requirement-id-index)
24. [Approval](#24-approval)

---

## 1. Introduction

### 1.1 Purpose
This SRS describes in detail what **Signature** must do and how it will be built. It is built from the BRD, the client meeting, the client's inputs of 30 September 2026 and the v1.2 scope update, so every requirement can be traced to its source. Logical elaborations are marked `Derived` and technical choices are marked `Proposed` — the client can accept or change both.

### 1.2 Product Name and Branding

*Table 1 — Product name and branding*

| Item | Value | Source |
| :--- | :--- | :--- |
| Official software name | **Signature** | Client 30-Sep |
| Name shown in the app | **SIGNATURE — Real Estate CRM** (logo at top of the sidebar) | Mockup |
| Tagline | **Building Better Tomorrow** (sidebar footer) | Mockup |
| Theme | Emerald Luxury — details in Section 17 | Mockup |
| Project shown in mockups | Eco Vista, Dhanbad (project banner on the dashboard) | Mockup |

### 1.3 Scope
One integrated platform for the full lifecycle of a plot sale: inventory, booking, customers, accounts and money receipts, EMI tracking with plot recovery, online payments, a 9-level associate hierarchy, direct and leadership commission, incentives, payout, career promotion, investor management with sponsor commission, notifications and reporting — with separate logins for Super Admin / staff, Property Advisors, Customers and Investors.

### 1.4 What Changed in v1.2

*Table 2 — Changes from v1.1 to v1.2*

| # | Change | Source | Section |
| :--- | :--- | :--- | :--- |
| 1 | Software name confirmed: Signature | Client 30-Sep | 1.2 |
| 2 | Full 9-level rank structure (PA → CBP) with direct and leadership commission, team rules, targets and review periods. AGM = Area Growth Manager. | Sheet | 5 |
| 3 | Incentive: ₹3,000 per eligible plot when 100% individual sales target is achieved | Sheet | 5, 9.11 |
| 4 | EMI Red status: plot is released only after Super Admin approval (resolves v1.1 Open Item 6) | Client 30-Sep | 9.6, 10 |
| 5 | Investor invited with a Sponsor Code: Sponsor earns 5% of the total investment after payment is verified | Client 30-Sep | 9.11, 9.14 |
| 6 | UI theme, colours, fonts, sidebar menu and dashboards from the client's mockups | Mockup | 8, 17 |
| 7 | Authentication, payment gateway, security, system design, APIs, use cases, system flowcharts | v1.2 / Proposed | 7, 9, 10–16 |
| 8 | Server setup, free tier vs paid costing, database (Supabase) costing and DB backup | Proposed | 22 |

### 1.5 Intended Audience
- **Client / business stakeholders** — for review and sign-off
- **Project manager** — for scope control and phase planning
- **Development and QA team** — as the technical reference

### 1.6 Definitions, Acronyms & Abbreviations

*Table 3 — Definitions*

| Term | Meaning |
| :--- | :--- |
| **PA · SPA · TM · AGM** | Property Advisor · Senior Property Advisor · Team Manager · **Area Growth Manager** (ranks 1–4). |
| **BM · RBM · ZBM** | Business Manager · Regional Business Manager · Zonal Business Manager (ranks 5–7). |
| **EBP · CBP** | Executive Business Partner · Crown Business Partner (ranks 8–9, the highest management ranks). |
| **Associate** | The person who sells plots (also called broker, agent or property advisor). Rank = PA … CBP. |
| **Direct sales commission** | Commission an associate earns on his own sale, by rank (PA 4% … ZBM 9%). |
| **Leadership commission** | Commission an upline earns on sales made in his downline (SPA 2%, TM 1% …). Called "override" in v1.1. |
| **Sponsor Code** | Unique code (Sponsor ID) an associate shares to bring a new associate or an investor under him. |
| **Incentive** | ₹3,000 per eligible plot sold when the associate achieves 100% of his individual sales target. |
| **Investor** | A user who invests money in the company's projects and receives a login to view his investment and returns. |
| **EMI · KYC** | Equated Monthly Installment · Know Your Customer (identity / document verification). |
| **Upline / Downline** | Upline = associate above in the hierarchy; Downline = associates below. |
| **Review period** | Period over which promotion criteria are measured: 6 months (ranks 1–7), annual (ranks 8–9). |
| **FR-ID** | Functional Requirement ID: `FR-<Module>-<Number>`, e.g. `FR-COM-002`. |
| **Payment gateway** | Online payment service (Razorpay proposed): UPI, cards, netbanking. |
| **RLS · JWT · API** | Row-Level Security (database returns only permitted rows) · signed session token · server endpoints used by the screens. |

### 1.7 References
- `BRD_Real_Estate_System.docx` — Business Requirements Document v1.0; client's original requirement note
- Client meeting discussion (commission, promotion, investors, customers, EMI rules)
- `SRS_Final v1.1` (28 September 2026)
- Client inputs, 30 September 2026: software name; Eco Vista Commission Structure sheet; Signature dashboard mockups (Admin and Property Advisor) with the Emerald Luxury theme; EMI Red approval note; investor sponsor commission note
- `Signature — Phase-wise Development & Implementation Plan v1.0`

---

## 2. How to Read This Document

*Table 4 — Source tags*

| Source tag | Meaning |
| :--- | :--- |
| **BRD** | Confirmed in the BRD / the client's original requirement note. |
| **Meeting** | Confirmed by the client in the meeting held after the BRD. |
| **BRD + Meeting** | Stated in the BRD and confirmed again in the meeting. |
| **Sheet** | From the client's Commission Structure sheet (30 Sept 2026). |
| **Client 30-Sep** | From the client's written instructions of 30 Sept 2026 (software name, EMI Red approval, investor sponsor commission). |
| **Mockup** | From the client's Signature UI mockups (30 Sept 2026). |
| **Derived** | A standard elaboration (screen, filter, button) built only from confirmed items. A recommendation; can be changed freely. |
| **v1.2** | Added in this version as part of the scope update (payment gateway, authentication, notification detail). For client confirmation. |
| **Proposed** | A technical design choice (technology, hosting, API, hex values not in the mockup). Does not change business behaviour. |
| **Open** | Information still to be provided or decided (Section 20). Nothing has been assumed for these. |

Where the client's 30-September inputs differ from v1.1, the newer input is followed and the change is shown in the requirement text. Worked examples use the client's own figures.

---

## 3. Overall Description & Core Concept

### 3.1 Product Perspective
A new, standalone, integrated system that joins three areas normally kept separate — real estate CRM, accounting, and associate/commission management — with investor and customer access, all connected through one hierarchy and permission layer.

### 3.2 Core Concept (Highest Priority)
- **Hierarchy management** — every associate sits in an upline-downline tree of up to 9 ranks. From SPA an associate can appoint juniors using his Sponsor Code.
- **Dynamic role and permission management** — the Super Admin creates roles and users and ticks the access each one gets. No role is hard-coded.

Commission, incentive, payout, promotion, reporting and notifications are all built on top of this base.

### 3.3 User Classes

*Table 5 — User classes*

| User class | Description |
| :--- | :--- |
| **Super Admin** | Full access. Lists properties, creates roles and users (User ID / Password), ticks access, sets commission, leadership %, targets and other Settings, approves plot release on Red EMI, and sees all plots (booked / not booked / cancelled). |
| **Property Advisor (PA … CBP)** | Shows properties, books plots, earns commission and incentives, tracks own target and (from SPA) builds a team through the Sponsor Code. Can refer investors with his Sponsor Code. |
| **Customer** | Logs in to see his own bookings and EMI status, including on mobile; can pay dues online (v1.2). |
| **Investor** | Invests through the Investor Form (optionally with a Sponsor Code), then logs in to see his investment and returns, and explores properties. Can show/book/sell only where the Super Admin grants access. |
| **Other roles** | Management, Accounts, Sales Admin, CRM and any other role the Super Admin creates, with custom feature access. |

---

## 4. All Features — Module Index

*Table 6 — Module index — all features (requirement counts in Appendix A)*

| Code | Module | What it does | Source |
| :--- | :--- | :--- | :--- |
| **PLT** | Plot Inventory, Layout & Status | Projects and plots, colour-coded interactive layout, plot status | BRD; Meeting |
| **BKG** | Plot Booking Workflow | Reserve → book → collect → complete; release expired reservation | BRD; Meeting |
| **CRM** | Customer CRM | Profile, KYC, nominee, history, documents, search, customer source | BRD; Mockup |
| **CPT** | Customer Portal | Own bookings, EMI status, receipts, mobile view | Meeting |
| **ACC** | Accounts, Money Receipt & Ledger | Receipts (PDF), ledger, EMI schedule, outstanding, refunds, expenses, penalty | BRD |
| **EMI** | EMI Tracking & Plot Recovery | Green → Orange → Yellow → Red; alerts; Super Admin approval before release | Meeting; Client 30-Sep |
| **CAN** | Cancellation Management | Cancel, release inventory, refund formula, no commission clawback | BRD; Meeting |
| **ASC** | Associate & Hierarchy | 9 ranks, profiles, rank history, tree, Sponsor Code onboarding | BRD; Meeting; Sheet |
| **ROL** | Dynamic Roles & Permissions | Roles, View/Add/Edit/Delete access, user creation | BRD; Meeting |
| **SLS** | Sales Tracking | Sales by individual, team, rank, project, date | BRD |
| **COM** | Commission System | Direct %, leadership %, incentive, investor sponsor 5% | Meeting; Sheet; Client 30-Sep |
| **PAY** | Payout System & Statement | Generated → Verified → Approved → Payable → Paid | BRD |
| **CAR** | Career, Promotion & Target | Criteria per rank, review periods, management approval for top ranks | BRD; Meeting; Sheet |
| **INV** | Investor Management | Investor form (with Sponsor Code), login, dashboard, returns, property access | Meeting; Client 30-Sep |
| **RPT** | Reports & Dashboard | Admin and Advisor dashboards (mockups), 7 report types, export | BRD; Meeting; Mockup |
| **NOT** | Notifications | In-app alerts and approval requests | BRD; Meeting; v1.2 |
| **SET** | Settings & Masters | Ranks, commission, targets, incentive, penalty, roles, gateway, master lists | BRD; Meeting; Sheet |
| **AUT** | Authentication (new) | Login, password rules, session, lockout, audit | v1.2 |
| **PGW** | Payment Gateway (new) | Online payment of booking / EMI (investor, if confirmed) | v1.2 |

---

## 5. Rank, Commission & Promotion Structure

This section reproduces the client's Commission Structure sheet (30 Sept 2026). It answers the v1.1 open question on AGM (now **Area Growth Manager**) and on the ranks above TM. All percentages, targets and rules are stored in Settings so they can be changed without code changes (`FR-COM-001`, `FR-SET-001..006`).

*Figure 1 — Rank ladder — direct and leadership commission by level (Sheet)*
- **L1 — PA:** 4% direct
- **L2 — SPA:** 6% direct · +2.00% leadership
- **L3 — TM:** 7% direct · +1.00% leadership
- **L4 — AGM:** 8% direct · +1.00% leadership
- **L5 — BM:** 8.50% direct · +0.50% leadership
- **L6 — RBM:** 8.75% direct · +0.25% leadership
- **L7 — ZBM:** 9% direct · +0.25% leadership
- **L8 — EBP:** Policy direct · +0.25% leadership
- **L9 — CBP:** Policy direct · +0.25% leadership

*Table 7 — Commission structure by rank (Sheet)*

| Lvl | Designation | Code | Direct sales comm. | Leadership comm. | Min. team structure | 6-month business target | Min. active team | Review period |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | Property Advisor | PA | 4% | — | Individual | 10 Plot / Flat Sales | — | 6 Months |
| 2 | Senior Property Advisor | SPA | 6% | 2.00% | 10 PA | Min. 60 Plot | Min. 8 Active PA | 6 Months |
| 3 | Team Manager | TM | 7% | 1.00% | 5 SPA | Team Target* | Min. 5 Active SPA | 6 Months |
| 4 | Area Growth Manager | AGM | 8% | 1.00% | 5 TM | Area Target* | Min. 5 Active TM | 6 Months |
| 5 | Business Manager | BM | 8.50% | 0.50% | 3 AGM | Business Target* | Min. 3 Active AGM | 6 Months |
| 6 | Regional Business Manager | RBM | 8.75% | 0.25% | 3 BM | Regional Target* | Min. 3 Active BM | 6 Months |
| 7 | Zonal Business Manager | ZBM | 9% | 0.25% | 3 RBM | Zonal Target* | Min. 3 Active RBM | 6 Months |
| 8 | Executive Business Partner | EBP | As per Company Policy | 0.25% | Defined by Company | Management KPI | As per Policy | Annual |
| 9 | Crown Business Partner | CBP | As per Company Policy | 0.25% | Defined by Company | Management KPI | As per Policy | Annual |

*Table 8 — Promotion criteria by rank (Sheet, verbatim)*

| Lvl | Code | Promotion criteria (as written in the sheet) |
| :--- | :--- | :--- |
| 1 | PA | Complete minimum 10 eligible sales within 6 months and maintain regular business activity. |
| 2 | SPA | Recruit/develop 10 PA, maintain min. 8 active PA, achieve min. 60% of business target, and develop 5 PA eligible for SPA. |
| 3 | TM | Develop 5 SPA, maintain min. 5 active SPA, achieve min. 60% of team target, and develop min. 5 SPA eligible for TM. |
| 4 | AGM | Develop 5 TM, maintain min. 5 active TM, achieve min. 60% of area target, and develop min. 3 TM eligible for AGM. |
| 5 | BM | Develop 3 AGM, maintain min. 3 active AGM, achieve min. 60% of business target, and develop min. 3 AGM eligible for BM. |
| 6 | RBM | Develop 3 BM, maintain min. 3 active BM, achieve min. 60% of regional target, and develop min. 3 BM eligible for RBM. |
| 7 | ZBM | Develop 3 RBM, maintain required active regional structure, achieve min. 60% of zonal target and successfully clear Management Performance Review. |
| 8 | EBP | Based on sustained business performance, leadership capability, organizational development, compliance and Management Approval. |
| 9 | CBP | Highest management rank based on exceptional business contribution, leadership, organizational growth, long-term performance and final Management/Board Approval. |

> **Sheet note and how the system reads it**
> - **Sheet note:** 100% Individual Sales Target achieved: ₹3,000 incentive per eligible plot sold.
> - **Reading used in this SRS (to be confirmed — Open Items 4–7):** the criteria in each row are what an associate at that rank must meet during the review period to move to the next rank; targets marked `*` are set by the company in Settings; direct % for EBP/CBP "as per Company Policy" is entered in Settings. The sheet's SPA row (min. 60 plots, 10 PA, 8 active PA) replaces the meeting example of v1.1 (SPA → TM: 50 plots in 6 months).

---

## 6. User Roles & Default Permission Matrix

Roles are fully dynamic (BRD and meeting). The matrix is a `Derived` starting configuration; every cell can be changed by the Super Admin. The last three rows are added in v1.2.

*Table 9 — Default permission matrix (Derived; editable by Super Admin)*

| Module | Super Admin | Management | Accounts | Sales Admin / CRM | Property Advisor | Customer | Investor |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Plot Inventory & Layout** | Full | View | View | Full | View | No | View |
| **Bookings & Sales** | Full | View | View | Full | Create + own | Own (view) | If permitted |
| **Customer CRM** | Full | View | View | Full | Own customers | Own profile | No |
| **Accounts / Money Receipts** | Full | View | Full | View | No | Own receipts | No |
| **EMI Tracking** | Full | View | Full | View | Own customers | Own EMI | No |
| **Associates & Team** | Full | View | No | View | Self + downline | No | No |
| **Commission & Payout** | Full | Approve | Verify / Approve | No | Own | No | No |
| **Career & Promotion** | Full | View | No | No | Self + downline | No | No |
| **Investor Management** | Full | View | No | No | Own referrals | No | Own |
| **Reports & Dashboard** | Full | Full | Accounts reports | Sales / inventory | Own / team | No | Own |
| **Settings & Masters** | Full | No | No | No | No | No | No |
| **EMI Red approval (v1.2)** | Approve | No | View | No | No | No | No |
| **Online Payments (v1.2)** | Full | View | View + reconcile | View | No | Pay own dues | Pay own investment (Open) |
| **Notifications (v1.2)** | Own | Own | Own | Own | Own | Own | Own |

*Notes:* `Full` = view, add, edit, delete. `"Own referrals"` = investors who joined with the associate's Sponsor Code (list and status only; Derived from the Client 30-Sep rule). Investor access to Bookings is granted by the Super Admin (Meeting).

---

## 7. Authentication & Access Control

Users do not sign up on their own, except associates joining through a Sponsor Code (`FR-ASC-005`). The Super Admin creates each user's User ID and Password and ticks the access that user gets (`FR-ROL-005`, `FR-INV-004`).

*Figure 2 — Login and session flow*
```mermaid
flowchart TD
    A[Super Admin creates user: User ID + temporary password + role] --> B[User logs in with User ID + password via HTTPS]
    B --> C[Supabase Auth verifies hashed password → issues session JWT]
    C --> D[First login: forced password change]
    D --> E[Every request carries the session token; server checks role permission + row-level security]
    E --> F[Inactivity timeout / logout → session ended; login recorded in audit log]
```

*Table 10 — Authentication rules*

| Topic | How it works | Source |
| :--- | :--- | :--- |
| **Login** | One Login page for all user types: User ID + Password. After login the user lands on his role-based dashboard. | Meeting; v1.2 |
| **Account creation** | Super Admin creates the user, sets a temporary password and assigns a role. | Meeting |
| **First login** | User must change the temporary password before continuing. | v1.2 |
| **Password rule** | Minimum 8 characters with letters and numbers; stored only as a secure hash. | Proposed |
| **Forgot password** | Super Admin resets it. Self-service reset by email/OTP needs an email/SMS service → Open Item 13. | v1.2 |
| **Failed logins** | Temporary lock after 5 wrong attempts (configurable). | Proposed |
| **Session** | Signed session token; auto-logout after 30 minutes of inactivity (configurable); Logout in the profile menu. | Proposed |
| **Deactivation** | Super Admin can deactivate a user; login stops, history is kept. | v1.2 |
| **Associate self-registration** | Join Form with Sponsor Code places the person under the Sponsor. Whether Super Admin approval is needed first → Open Item 12. | Meeting; Open |
| **Audit** | Every login, logout and failed attempt is written to the Audit Log. | v1.2 |

---

## 8. Navigation, Pages, Tabs, Buttons & Dashboards

The sidebar menus below are taken from the client's mockups (Admin and Property Advisor). Sub-pages and tabs are `Derived` so that every confirmed feature has a place. Every user sees only the menus, tabs and buttons his role allows (Section 6).

### 8.1 Admin Site Map

*Figure 3 — Signature Admin navigation — sidebar menus (Mockup) with sub-pages (Derived)*

- **Dashboard:** Role-based home · Quick Actions
- **Projects:** Project List · Project Details
- **Properties / Plots:** Plot List · Plot Layout View · Plot Status Board
- **Customers:** Customer List · Customer Profile · Follow-ups (confirm)
- **Bookings:** New Booking · Reservations · Booking List · Cancellations
- **Payments:** Record Payment · EMI / Outstanding · EMI Red Approvals · Online Payments · Refunds
- **Receipts:** Receipt List · Customer Ledger
- **Sales Team:** Associate Directory · Team Tree · Sponsor Code & Join · Rank & Promotion
- **Investors:** Investor Form · Investor List · Investor Dashboard
- **Payouts:** Commission Statement · Incentives · Payout Requests · Payout Status
- **Expenses:** Project Expenses
- **Reports:** Sales · Collection · Outstanding · Inventory · Payout · Team Performance · Accounts
- **Masters:** Ranks & Codes · Payment Modes / Types · Customer Sources · Document Types
- **Communication:** Notifications · (scope to confirm)
- **Settings:** Roles & Permissions · Users · Commission Rules · Promotion Targets · Late Penalty · Payment Gateway · Company Profile

*Table 11 — Top bar (all logged-in users)*

| Top bar element | What it does | Source |
| :--- | :--- | :--- |
| **Menu icon (☰)** | Collapse / expand the sidebar | Mockup |
| **Global search** | Search customers, plots, bookings, receipts, payments | Mockup |
| **+ New Booking** | Opens the New Booking stepper (only if the role can add bookings) | Mockup |
| **Notification bell** | Unread count and latest notifications | Mockup |
| **Messages icon** | Opens Communication (scope to confirm — Open Item 10) | Mockup |
| **Profile menu** | Name and role; Change Password; Logout | Mockup; v1.2 |
| **Date selector** | Dashboard date (e.g. Today) | Mockup |

### 8.2 Sidebar Menu per Role

*Table 12 — Sidebar menu per role*

| Role | Sidebar menu | Source |
| :--- | :--- | :--- |
| **Super Admin** | Dashboard · Projects · Properties / Plots · Customers · Bookings · Payments · Receipts · Sales Team · Investors · Payouts · Expenses · Reports · Masters · Communication · Settings | Mockup |
| **Property Advisor** | Dashboard · My Customers · My Bookings · My Payments · My Team · Projects · Commissions · Reports | Mockup |
| **Management / Accounts / Sales Admin** | Items of the Admin menu that the role can View (Section 6) | Derived |
| **Customer** | Dashboard · My Bookings · My EMI Status · My Receipts · Pay Online · Notifications | Meeting; v1.2 |
| **Investor** | Dashboard (investment & returns) · Explore Properties · Bookings (only if permitted) · Notifications | Meeting |

### 8.3 Dashboards

*Table 13 — Dashboard widgets per role*

| Dashboard | Widgets (from mockups) | Source |
| :--- | :--- | :--- |
| **Admin** | Greeting and date · KPI cards: Total Projects, Total Plots, Total Customers, Total Bookings, Total Revenue, Pending Payment (each with "this month" change) · Sales Overview (bookings and revenue by month, This Year filter) · Plot Status donut with project filter · Bookings by Project · Payment Collection (billed, received, pending, % received) · Customer Sources · Recent Bookings table (customer, project, plot, date, amount, payment status, advisor, view) · Quick Actions: Add Customer, Create Booking, Record Payment, Generate Receipt, Add New Plot · Project banner (View Project) | Mockup |
| **Property Advisor** | Greeting · project banner · KPI cards: My Customers, My Bookings, My Earnings, Pending Follow-ups · My Sales Performance chart · Target Progress (half-yearly: target, achieved, pending, % completed) · Recent Bookings · My Pending Follow-ups | Mockup |
| **Customer** | My plot(s), next EMI due, EMI status colour, last receipt, Pay Now | Derived |
| **Investor** | Investor status, amount invested, returns (format from client — Open Item 1) | Meeting |

> Numbers shown on the mockups (e.g. 779 plots, ₹4.8 Cr) are sample values. Plot Status on the mockup lists Available, Reserved, Sold, Blocked and Cancelled; **Booked** (`FR-PLT-002`) will be added to the same widget.

### 8.4 Page Catalogue with Tabs and Buttons

A button appears only if the role has the permission shown in brackets.

*Table 14 — Page catalogue — tabs and buttons (Derived from Mockup menus)*

| ID | Menu › Page | Tabs / sections | Buttons (permission) | FRs |
| :--- | :--- | :--- | :--- | :--- |
| P01 | Login | User ID, Password | Login · Show password | AUT-001 |
| P02 | Change Password | Old / new / confirm | Save Password | AUT-003 |
| P03 | Dashboard | Widgets per role (8.3) | Quick Actions · View All · filters | RPT-004, 005 |
| P04 | Projects › Project List | Projects with plot counts | Add Project (Add) · Edit (Edit) · Delete (Delete) · View | PLT-004 |
| P05 | Properties › Plot List | Plot No., size, area, rate, facing, corner, premium, status | Add New Plot (Add) · Edit · Block / Unblock (Edit) · Export | PLT-001, 006 |
| P06 | Properties › Plot Layout View | Colour-coded map; filters project, status; plot panel | Open Plot · Reserve (Add) · Book (Add) | PLT-003, 005 |
| P07 | Properties › Plot Status Board | Booked / not booked / cancelled per project | Filter · Export | RPT-003 |
| P08 | Customers › Customer List | Search: name, plot, project, associate; source | Add Customer (Add) · View · Edit (Edit) | CRM-002, 005 |
| P09 | Customers › Customer Profile | Contact · KYC · Nominee · Bookings · Payments · Documents | Edit · Upload KYC (Add) · Download | CRM-001, 004 |
| P10 | Customers › Follow-ups | Customer, task, due date (mockup) | Add Follow-up · Mark Done (scope Open) | CRM-006 |
| P11 | Bookings › New Booking | Select Plot → Customer → Rate → Discount → Payment Plan → Booking | Next · Back · Confirm Booking (Add) | BKG-001, 003, 004 |
| P12 | Bookings › Reservations | Active / expired reservations | Convert to Booking (Add) · Release Plot (Edit) | BKG-002 |
| P13 | Bookings › Booking List | Filters: project, status, associate, date; payment status | View · Cancel Booking (Edit) · Mark Registration Complete (Edit) · Export | BKG-006 |
| P14 | Bookings › Cancellations | Cancelled bookings with refund | Calculate Refund · Mark Refund Paid (Edit) | CAN-001..003 |
| P15 | Payments › Record Payment | Booking, amount, mode, txn ref, date | Save & Generate Receipt (Add) | ACC-003, 007 |
| P16 | Payments › EMI / Outstanding | Filters: EMI colour, project, customer, due date | Record Payment (Add) · View Booking · Export | ACC-008, EMI-001..005 |
| P17 | Payments › EMI Red Approvals | Plots with 3 consecutive missed EMIs | Approve Release · Reject (Super Admin) | EMI-004, 006, 007 |
| P18 | Payments › Online Payments | Gateway transactions: success / failed / pending | View · Re-check Status (Edit) · Export | PGW-005 |
| P19 | Payments › Refunds | Refund list and status | Mark Refund Paid (Edit) | CAN-002 |
| P20 | Receipts › Receipt List | Receipts with the 11 linkage fields | Download PDF · Generate Receipt · Search | ACC-003 |
| P21 | Receipts › Customer Ledger | Debit / credit with balance | Download PDF · Export Excel | ACC-002 |
| P22 | Sales Team › Associate Directory | Rank, code, sponsor, status | Add Associate (Add) · Edit · Deactivate (Delete) | ASC-001 |
| P23 | Sales Team › Team Tree | Upline–downline tree, 9 ranks | Expand / Collapse · Search | ASC-002, 006 |
| P24 | Sales Team › Sponsor Code & Join | My Sponsor Code; public Join Form | Copy Code · Share Link · Submit (public) | ASC-004, 005, 007 |
| P25 | Sales Team › Rank & Promotion | Target progress, criteria status, rank history, approvals | Approve Promotion (ZBM / EBP / CBP) | CAR-001..008 |
| P26 | Investors › Investor Form | Investor details, amount, Sponsor Code (optional) | Submit · Pay Online (if confirmed) | INV-002, 003, 010 |
| P27 | Investors › Investor List | Investors, investments, sponsor, payment status | Add Investor (Add) · Verify Payment (Edit) · Issue Login (Add) | INV-004, 009, 011 |
| P28 | Investors › Investor Dashboard | Investor status, amount, returns | Explore Properties | INV-005, 007 |
| P29 | Payouts › Commission Statement | Direct, leadership, incentive, sponsor lines | Filter period · Download | COM-007, PAY-004 |
| P30 | Payouts › Incentives | Associates at 100% target; eligible plots | View · Export | COM-009 |
| P31 | Payouts › Payout Requests / Status | Payouts by stage | Verify · Approve · Mark Payable · Mark Paid | PAY-001..003 |
| P32 | Expenses › Project Expenses | Expenses per project | Add Expense (Add) · Edit · Delete | ACC-001 |
| P33 | Reports | Sales · Collection · Outstanding · Inventory · Payout · Team Performance · Accounts | Filter · Export Excel / PDF | RPT-001, 002 |
| P34 | Masters | Ranks & codes · Payment modes / types · Customer sources · Document types | Add · Edit · Deactivate | SET-008 |
| P35 | Communication | Notifications list (further scope Open) | Mark Read · Mark All Read | NOT-001..005 |
| P36 | Settings › Roles & Permissions · Users | Roles; module × View/Add/Edit/Delete; users | Create Role · Save Access · Create User · Reset Password · Deactivate | ROL-001..005 |
| P37 | Settings › Commission Rules | Direct %, leadership %, incentive ₹, investor sponsor % | Edit · Save | SET-001, 002, 006 |
| P38 | Settings › Promotion Targets | Criteria per rank (Section 5) | Edit · Save | SET-003 |
| P39 | Settings › Late Penalty · Payment Gateway · Company Profile | Penalty on/off and rule; gateway keys, test/live; logo, address | Toggle · Save · Test Connection | SET-004, 007 |
| P40 | Customer › My Bookings · My EMI Status · My Receipts | Own data; EMI month-wise with colour | Pay Now · Download PDF | CPT-001..004, PGW-002 |
| P41 | Settings › Audit Log | Who did what, when | Filter · Export | AUT-007 |

> Property Advisor pages (*My Customers, My Bookings, My Payments, My Team, Projects, Commissions, Reports*) are the same pages as above filtered to his own / downline data (`FR-ROL-003`).

---

## 9. Detailed Functional Requirements (Module-wise)

There are **122 functional requirements**. Priority: `H` = High (core), `M` = Medium. **"Changed"**, **"New"** and **"Resolved"** mark updates from the client's 30-September inputs. The Source column follows Section 2.

### 9.1 [PLT] Plot Inventory, Layout & Status — Priority: H

| FR-ID | Requirement | Source |
| :--- | :--- | :--- |
| FR-PLT-001 | Project-wise plot inventory with: Plot No., Size, Area, Rate, Facing, Corner Plot flag, Premium Charges. | BRD |
| FR-PLT-002 | Plot status shown as one of: Available, Reserved, Booked, Sold, Blocked, Cancelled. | BRD |
| FR-PLT-003 | Interactive plot layout: clicking a plot shows full plot and booking/customer details, according to the viewer's permission. | BRD |
| FR-PLT-004 | A Project List screen to add/edit projects before plots are added to them. | Derived |
| FR-PLT-005 | Plot layout can be filtered by status (colour-coded) and by project. | Derived |
| FR-PLT-006 | An authorized user can mark a plot as Blocked (not available for sale). | Derived |
| FR-PLT-007 | Properties are listed by the Super Admin; Property Advisors and Investors can view them according to the access given. | Meeting |

### 9.2 [BKG] Plot Booking Workflow — Priority: H

| FR-ID | Requirement | Source |
| :--- | :--- | :--- |
| FR-BKG-001 | A plot can be reserved for a customer before booking is confirmed. | BRD |
| FR-BKG-002 | If a reservation expires without the required payment, an authorized user can release the plot back to Available Inventory. | BRD |
| FR-BKG-003 | Rate and Discount are captured at booking, per plot and per customer. | BRD |
| FR-BKG-004 | Two payment plans at booking: EMI and Full Payment. | BRD |
| FR-BKG-005 | A PDF money receipt is generated at each payment (see FR-ACC-003). | BRD |
| FR-BKG-006 | A Booking List screen with filters by project, status, associate and date. | Derived |
| FR-BKG-007 | A Property Advisor can show properties and book plots for customers. An Investor can do the same only where the Super Admin has granted that access. | Meeting |

### 9.3 [CRM] Customer CRM — Priority: H

| FR-ID | Requirement | Source |
| :--- | :--- | :--- |
| FR-CRM-001 | Customer profile: contact details, KYC documents, nominee details, booking history, payment history, uploaded documents. | BRD |
| FR-CRM-002 | Customers can be searched/filtered by name, plot, project or associate. | Derived |
| FR-CRM-003 | GST is an optional field for the Customer and never blocks booking or receipt generation. | BRD |
| FR-CRM-004 | KYC documents can be uploaded and viewed against a customer record. | Derived |
| FR-CRM-005 | Customer Source is recorded for each customer (Direct Inquiry, Website, Channel Partner, Reference, Other — list kept in Masters) and shown on the dashboard. | Mockup |
| FR-CRM-006 | Follow-ups (customer, task, due date) shown on the Advisor dashboard as "Pending Follow-ups". Shown on the mockup; inclusion in scope to be confirmed (Open Item 10). | Mockup · Open |

### 9.4 [CPT] Customer Portal (Customer Login) — Priority: H

| FR-ID | Requirement | Source |
| :--- | :--- | :--- |
| FR-CPT-001 | The customer is a login user and can view his own details. | Meeting |
| FR-CPT-002 | The customer can see his own EMI plan (e.g. that the EMI runs for a number of months) and his payment status against each month. | Meeting |
| FR-CPT-003 | The customer portal can be viewed on a mobile phone. | Meeting |
| FR-CPT-004 | The customer can download his own money receipts (PDF). | Derived |

### 9.5 [ACC] Accounts, Money Receipt & Customer Ledger — Priority: H

| FR-ID | Requirement | Source |
| :--- | :--- | :--- |
| FR-ACC-001 | Track booking amount, EMI schedule, outstanding balance, overdue amounts, receipts, refunds, cancellations and project expenses. | BRD |
| FR-ACC-002 | A complete debit/credit ledger is maintained for every customer. | BRD |
| FR-ACC-003 | A uniquely numbered PDF money receipt is generated for every payment, linked as shown in Fig. 6 (Financial Transaction Linkage). | BRD |
| FR-ACC-004 | Payment plans supported: EMI and Full Payment. | BRD |
| FR-ACC-005 | Late payment penalty is optional; the Admin enables/disables and configures it from Settings. | BRD |
| FR-ACC-006 | GST is an optional field for the Associate/Broker and never blocks a transaction. | BRD |
| FR-ACC-007 | Payment collection is by manual entry by default. Online payment through the gateway is added in v1.2 (Module PGW). | BRD · v1.2 |
| FR-ACC-008 | An Outstanding/Overdue report filterable by project, customer and due date. | Derived |

### 9.6 [EMI] EMI Tracking & Plot Recovery — Priority: H

| FR-ID | Requirement | Source |
| :--- | :--- | :--- |
| FR-EMI-001 | The system tracks every EMI due month of a booking and whether it was paid on time. | Meeting |
| FR-EMI-002 | Missed-EMI status colours: Green (on time) → Orange (1st EMI missed) → Yellow (2nd EMI missed) → Red (3 consecutive EMIs missed). | Meeting |
| FR-EMI-003 | On every missed EMI, an automatic notification goes to the customer and to the associate who brought the customer. | Meeting |
| FR-EMI-004 | **Changed:** when the status reaches Red, the plot is sent for **Super Admin approval**. Only after the Super Admin approves does the plot come out of the customer's hands and return to Available Inventory. Refund follows FR-CAN-002. | Meeting · Client 30-Sep |
| FR-EMI-005 | The colour indicator is shown alongside the plot status as a separate EMI-health indicator. | Derived |
| FR-EMI-006 | If the Super Admin rejects the release, the plot stays with the customer and EMI tracking continues. | Derived |
| FR-EMI-007 | Each approval or rejection is recorded with user, date/time and remark (audit trail). | v1.2 |

### 9.7 [CAN] Cancellation Management — Priority: H

| FR-ID | Requirement | Source |
| :--- | :--- | :--- |
| FR-CAN-001 | Plot cancellation with automatic inventory release (plot returns to Available). | BRD |
| FR-CAN-002 | Refund = amount paid by the customer minus commission, GST and government fee; the remaining amount is returned to the customer. | Meeting |
| FR-CAN-003 | Commission already paid to an associate is not reversed or clawed back on a later cancellation. | BRD |

### 9.8 [ASC] Associate & Hierarchy Management — Priority: H (Core)

| FR-ID | Requirement | Source |
| :--- | :--- | :--- |
| FR-ASC-001 | **Changed:** associate profile: rank (PA, SPA, TM, AGM, BM, RBM, ZBM, EBP, CBP — Section 5), Associate Code, KYC, joining date, rank history. | BRD · Sheet |
| FR-ASC-002 | The associate network is represented as an upline-downline hierarchy tree. | BRD |
| FR-ASC-003 | An associate who has been promoted to Senior Property Advisor (SPA) can appoint juniors under him. | Meeting |
| FR-ASC-004 | Each SPA has a Sponsor Code (Sponsor ID) that he shares with people he wants to bring in. | Meeting |
| FR-ASC-005 | A new associate joins by filling the registration form using the sponsor's code, and is placed under that sponsor in the hierarchy. | Meeting |
| FR-ASC-006 | A visual Team Tree screen shows an associate's downline. | Derived |
| FR-ASC-007 | A Sponsor can also give his Sponsor Code to an investor; the investment is then linked to that Sponsor (FR-INV-010). Which ranks receive a Sponsor Code for investor referrals → Open Item 8. | Client 30-Sep |

### 9.9 [ROL] Dynamic Roles & Permissions — Priority: H (Core)

| FR-ID | Requirement | Source |
| :--- | :--- | :--- |
| FR-ROL-001 | The Admin can create new roles at any time; roles are not fixed in code. | BRD |
| FR-ROL-002 | Feature/module-level access (View / Add / Edit / Delete) is assigned to each role from a permission screen. | BRD |
| FR-ROL-003 | An associate's data visibility (own data vs downline data) is governed by the assigned role and hierarchy position. | BRD |
| FR-ROL-004 | Four primary login users: Customer, Property Advisor, Investor and Super Admin. Each sees the panel according to the access given. | Meeting |
| FR-ROL-005 | The Super Admin creates the User ID and Password of a user and ticks the access that user should get. | Meeting |

### 9.10 [SLS] Sales Tracking — Priority: M

| FR-ID | Requirement | Source |
| :--- | :--- | :--- |
| FR-SLS-001 | Sales views by individual, team, rank, project and date range. | BRD |

### 9.11 [COM] Commission System — Priority: H

| FR-ID | Requirement | Source |
| :--- | :--- | :--- |
| FR-COM-001 | Commission % is configurable per rank from the Settings page; nothing is hard-coded. | BRD + Meeting |
| FR-COM-002 | **Changed:** direct sales commission by rank: PA 4%, SPA 6%, TM 7%, AGM 8%, BM 8.50%, RBM 8.75%, ZBM 9%; EBP and CBP as per company policy (value entered in Settings). | Meeting · Sheet |
| FR-COM-003 | When a downline PA sells, the PA earns 4% and the upline SPA earns a 2% override (leadership) commission. | Meeting |
| FR-COM-004 | **Changed:** leadership commission on downline sales by rank: SPA 2.00%, TM 1.00%, AGM 1.00%, BM 0.50%, RBM 0.25%, ZBM 0.25%, EBP 0.25%, CBP 0.25%. How it applies when a rank is missing in the upline chain → Open Item 4. | Sheet |
| FR-COM-005 | **Resolved:** commission % for TM and all higher ranks is taken from the Commission Structure sheet (Section 5) and stored in Settings. | Sheet |
| FR-COM-006 | Commission already paid is not reversed on later cancellation (see FR-CAN-003). | BRD |
| FR-COM-007 | A Commission Statement screen per associate shows rank %, computed amount and source booking. | Derived |
| FR-COM-008 | Any commission for an Investor who himself sells a property is configured from Settings; whether it applies is pending (Open Item 3). | Open |
| FR-COM-009 | **New:** incentive of ₹3,000 per eligible plot sold when an associate achieves 100% of his individual sales target. Meaning of "eligible plot" → Open Item 7. | Sheet |
| FR-COM-010 | **New:** if an investor invests through a Sponsor's Code, the Sponsor earns 5% of the total investment amount made by that investor. It is calculated and credited only after the investor's payment has been received and verified by the Company. | Client 30-Sep |

### 9.12 [PAY] Payout System & Statement — Priority: H

| FR-ID | Requirement | Source |
| :--- | :--- | :--- |
| FR-PAY-001 | Payout workflow: Generated → Verified → Approved → Payable → Paid. | BRD |
| FR-PAY-002 | Associate-wise commission/payout statement with full transaction history. | BRD |
| FR-PAY-003 | The relevant approver is notified when a payout reaches Verified/Approved status. | Derived |
| FR-PAY-004 | The statement shows direct, leadership, incentive and investor-sponsor commission as separate lines. | Derived |

### 9.13 [CAR] Career, Promotion & Target Tracking — Priority: H

| FR-ID | Requirement | Source |
| :--- | :--- | :--- |
| FR-CAR-001 | **Changed:** deals and team data are tracked automatically for promotion PA → SPA → TM → AGM → BM → RBM → ZBM → EBP → CBP. | BRD + Meeting · Sheet |
| FR-CAR-002 | Target values and criteria per rank (sales count, period, team size, active team) are configurable from Settings. | BRD + Meeting · Sheet |
| FR-CAR-003 | Promotion is processed once the target is achieved. | BRD |
| FR-CAR-004 | **Changed:** criteria per rank as in the sheet (Section 5): minimum team structure, 6-month business target, minimum active team, 60% of team/area/business target and development of eligible juniors. Replaces the v1.1 meeting example (SPA → TM: 50 plots in 6 months). | Sheet |
| FR-CAR-005 | Targets marked `*` in the sheet (Team, Area, Business, Regional, Zonal Target) are set by the company in Settings; values pending (Open Item 5). | Sheet · Open |
| FR-CAR-006 | A "My Target" screen / Target Progress widget shows each associate's progress (target, achieved, pending, %). | Derived · Mockup |
| FR-CAR-007 | **New:** review period is 6 months for ranks 1–7 and annual for ranks 8–9. ZBM needs a Management Performance Review; EBP needs Management Approval; CBP needs final Management/Board Approval — the system records the approval before the rank changes. | Sheet |
| FR-CAR-008 | **New:** "active" associate (for minimum active team) is measured by a rule set in Settings; the rule is pending (Open Item 7). | Sheet · Open |

### 9.14 [INV] Investor Management — Priority: H

| FR-ID | Requirement | Source |
| :--- | :--- | :--- |
| FR-INV-001 | The Investor is a separate user type from customers and associates. Investors put money into the company's projects. | Meeting |
| FR-INV-002 | The company provides an Investor Form (issued from the company's ID). The investor fills it with the investment amount and details. | Meeting |
| FR-INV-003 | The investor makes the payment. Mode (manual entry or online gateway) is pending confirmation (Open Item 2). | Open |
| FR-INV-004 | After the investment, the Super Admin issues a User ID and Password to the investor. | Meeting |
| FR-INV-005 | The investor dashboard shows that he is an investor in the company, the amount invested, and the returns he receives. | Meeting |
| FR-INV-006 | The exact page format, how returns are calculated and how often they are paid will be provided by the client. | Open |
| FR-INV-007 | The investor can explore all properties listed by the Super Admin. | Meeting |
| FR-INV-008 | The investor can show, book and sell properties like a Property Advisor, only where the Super Admin grants that access. | Meeting |
| FR-INV-009 | The Super Admin can view the list of investors and their investments. | Derived |
| FR-INV-010 | **New:** the Investor Form has an optional Sponsor Code field; the investment is linked to that Sponsor. | Client 30-Sep |
| FR-INV-011 | **New:** an authorized user marks the investor's payment as Received & Verified; only then is the Sponsor's 5% commission generated (FR-COM-010). | Client 30-Sep |

### 9.15 [RPT] Reports & Dashboard — Priority: M

| FR-ID | Requirement | Source |
| :--- | :--- | :--- |
| FR-RPT-001 | Reports/dashboards for: sales, collection, outstanding, inventory, payout, team performance and accounts. | BRD |
| FR-RPT-002 | Reports are viewable/exportable according to the viewer's role permissions. | BRD |
| FR-RPT-003 | The Super Admin can see how many plots are booked, not booked and cancelled. | Meeting |
| FR-RPT-004 | Admin dashboard with the widgets shown in the mockup (Section 8.3). | Mockup |
| FR-RPT-005 | Property Advisor dashboard with the widgets shown in the mockup (Section 8.3). | Mockup |

### 9.16 [NOT] Notifications — Priority: M

| FR-ID | Requirement | Source |
| :--- | :--- | :--- |
| FR-NOT-001 | In-app notifications for: payment due / EMI overdue, booking, target achievement, promotion and payout status. | BRD |
| FR-NOT-002 | Missed-EMI notifications to the customer and to the associate (see FR-EMI-003). | Meeting |
| FR-NOT-003 | SMS/WhatsApp delivery is not included now; it can be added later as a separate chargeable service. | BRD |
| FR-NOT-004 | Notification bell with unread count; mark as read / mark all read; click opens the related record. | Derived |
| FR-NOT-005 | Approval requests go to the approver as notifications: EMI Red plot release (Super Admin), ZBM/EBP/CBP promotion (Management), investor payment verification. | v1.2 |

### 9.17 [SET] Settings & Masters (Admin Configuration) — Priority: H

| FR-ID | Requirement | Source |
| :--- | :--- | :--- |
| FR-SET-001 | Rank-wise direct commission % for all 9 ranks. | BRD + Meeting · Sheet |
| FR-SET-002 | Leadership commission % per rank and the levels it applies to. | Meeting · Sheet |
| FR-SET-003 | Promotion criteria per rank (team structure, business target, active team, review period). | BRD + Meeting · Sheet |
| FR-SET-004 | Late payment penalty: enable/disable and rule. | BRD |
| FR-SET-005 | Roles and feature-level permissions, and user creation (User ID / Password). | BRD + Meeting |
| FR-SET-006 | Incentive amount (₹3,000 per eligible plot) and investor sponsor commission (5%). | Sheet · Client 30-Sep |
| FR-SET-007 | Payment gateway: enable/disable, API keys, test/live mode. | v1.2 |
| FR-SET-008 | Masters: ranks and codes, payment modes, payment types, customer sources, document types. | Derived · Mockup |

### 9.18 [AUT] Authentication (new in v1.2) — Priority: H

| FR-ID | Requirement | Source |
| :--- | :--- | :--- |
| FR-AUT-001 | Login with User ID and Password issued by the Super Admin (FR-ROL-005). | Meeting · v1.2 |
| FR-AUT-002 | Passwords are stored only as secure hashes and are never shown to anyone. | v1.2 |
| FR-AUT-003 | On first login (and after a reset) the user must set a new password. | v1.2 |
| FR-AUT-004 | The Super Admin can reset a password and deactivate / reactivate a user. | v1.2 |
| FR-AUT-005 | Session ends after a configurable inactivity period; the user can log out at any time. | v1.2 |
| FR-AUT-006 | Account is temporarily locked after a configurable number of failed login attempts. | v1.2 |
| FR-AUT-007 | Every login, logout, failed attempt and every create/edit/delete/approve action is written to an Audit Log visible to the Super Admin. | v1.2 |
| FR-AUT-008 | Whether an associate who registers with a Sponsor Code can log in immediately or needs Super Admin approval first — pending (Open Item 12). | Open |

### 9.19 [PGW] Payment Gateway (new in v1.2) — Priority: H

| FR-ID | Requirement | Source |
| :--- | :--- | :--- |
| FR-PGW-001 | Online payment through a payment gateway (Razorpay proposed) in addition to manual entry, which remains available. | v1.2 |
| FR-PGW-002 | The customer can pay a booking amount or EMI due online from the Customer Portal (Pay Now). | v1.2 |
| FR-PGW-003 | A payment is marked successful only after server-side verification of the gateway signature / webhook; the browser's "success" alone never marks it paid. | v1.2 |
| FR-PGW-004 | On a verified payment the system automatically generates the PDF money receipt, posts the ledger entry, updates the EMI status and notifies the customer and associate. | v1.2 |
| FR-PGW-005 | Failed and pending payments are stored with their status; Accounts has an Online Payments screen to reconcile with gateway settlements. | v1.2 |
| FR-PGW-006 | The gateway can be enabled/disabled and its keys configured in Settings; a test mode is used until go-live. | v1.2 |
| FR-PGW-007 | Investor payment through the gateway — only if confirmed (Open Item 2). | Open |
| FR-PGW-008 | Refund on cancellation is recorded manually by default; refund through the gateway is optional (Open Item 18). | v1.2 · Open |

---

## 10. Workflows & System Flowcharts

### 10.1 Overall System Flow

*Figure 4 — Overall system flow — from login to every action (v1.2)*
```mermaid
flowchart TD
    A[User opens website] --> B[Login: User ID + Password]
    B --> C{Credentials valid & user active?}
    C -- No --> D[Show error; lock after repeated failures]
    C -- Yes --> E[Load role + permissions + hierarchy position]
    E --> F[Role-based dashboard & menu]
    F --> G1[Super Admin / Staff: Inventory · CRM · Bookings · Accounts · EMI · Payouts · Reports · Settings]
    F --> G2[Property Advisor: Show & book plots · Own customers · Commission · Target · Team SPA+]
    F --> G3[Customer: My bookings · EMI status · Receipts · Pay online]
    F --> G4[Investor: Investment & returns · Explore properties · Book/sell if granted]
    G1 & G2 & G3 & G4 --> H[Every action → API → permission check → database row-level security → audit log → notification if any]
```

### 10.2 Plot Selling / Booking Workflow

Available Plot → Reserve → Customer Registration → KYC → Price Confirmation → Booking Amount → Money Receipt → Plot Booked → Payment Schedule → Collection Tracking → Full Payment → Registration / Sale Completion. If a reservation expires without the required payment, an authorized user releases the plot back to Available Inventory.

*Figure 5 — Plot selling / booking workflow (BRD)*
```mermaid
flowchart LR
    subgraph Left
        direction TB
        S1[1. Available Plot] --> S2[2. Reserve Plot]
        S2 --> S3[3. Customer Registration]
        S3 --> S4[4. KYC Verification]
        S4 --> S5[5. Price Confirmation]
        S5 --> S6[6. Booking Amount Collected]
    end
    subgraph Right
        direction TB
        S7[7. Money Receipt Generated PDF] --> S8[8. Plot Status: Booked]
        S8 --> S9[9. Payment Schedule Created]
        S9 --> S10[10. Collection Tracking EMI / Full]
        S10 --> S11[11. Full Payment Received]
        S11 --> S12[12. Registration / Sale Completion]
    end
    S6 --> S7
    S2 -.-> EX[Exception: reservation expires without required payment → authorized user releases plot to Available step 1]
    EX --> S1
```

### 10.3 Financial Transaction Linkage

*Figure 6 — Every financial transaction is linked from Project to Collected By (BRD)*
```
Project → Plot No. → Customer → Associate → Payment Type → Amount → Payment Mode → Txn Reference → Receipt No. → Date → Collected By
```

### 10.4 Associate → Commission → Promotion Chain

*Figure 7 — How an associate's sales lead to commission, payout and promotion (BRD)*
```
Associate → Rank → Upline → Downline Team → Individual Sales → Team Sales → Commission → Payout → Target Achievement → Promotion
```

### 10.5 Sponsor Code — Associates and Investors

*Figure 8 — Sponsor Code use for team building and investor referral (Meeting + Client 30-Sep)*
```mermaid
flowchart TD
    A["Associate with a Sponsor Code (SPA and above for team building — FR-ASC-003)"] --> B[Shares the code with a new associate or with an investor]
    B --> C[New associate: fills Join Form with the code → placed under the Sponsor in the hierarchy]
    B --> D[Investor: enters the code in the Investor Form → investment linked to the Sponsor]
    C --> E[Associate sales → leadership commission to uplines]
    D --> F[Investor payment verified → 5% to the Sponsor]
```

### 10.6 Commission, Leadership Commission, Incentive & Payout

*Figure 9 — Commission, leadership, incentive and payout workflow (BRD + Meeting + Sheet)*
```mermaid
flowchart TD
    A[Sale / Deal Closed] --> B["Seller's direct commission (rank-wise %, from Settings)"]
    B --> C["Leadership commission to each upline rank (SPA 2% · TM 1% · AGM 1% · BM 0.5% · RBM / ZBM / EBP / CBP 0.25%)"]
    C --> D["Incentive check: ₹3,000 per eligible plot if 100% individual target achieved"]
    D --> E[Payout: Generated]
    E --> F[Payout: Verified]
    F --> G[Payout: Approved]
    G --> H[Payout: Payable → Paid]
    E --> Q{Plot cancelled later?}
    Q -- Yes --> R["Commission already paid is NOT reversed (confirmed policy)"]
```

### 10.7 Career & Promotion

*Figure 10 — Career and promotion workflow for 9 ranks (Sheet)*
```mermaid
flowchart TD
    A["Associate at current rank (e.g. SPA)"] --> B["Criteria for the rank set in Settings (Sheet): team structure · active team · business target"]
    B --> C["System tracks, over the review period (6 months; annual for EBP / CBP): sales, team size, active members, eligible juniors"]
    C --> D{All criteria met?}
    D -- No --> E[Remain at rank; keep tracking]
    D -- Yes --> F{Rank needs Management review / approval?}
    F -- Yes --> G["ZBM review, EBP, CBP: Management / Board approves first"]
    F -- "No (PA → … → RBM)" --> H[Promoted to next rank; rank history saved; new commission % applies]
    G --> H
```

### 10.8 EMI Missed Status & Plot Recovery

Each missed EMI moves the EMI indicator from Green to Orange, Yellow and finally Red. At Red (3 consecutive EMIs missed) the case goes to the Super Admin. **Only after the Super Admin approves** does the plot return to sale; the customer is refunded: amount paid minus commission, GST and government fee.

*Figure 11 — EMI missed status and plot recovery with Super Admin approval (Meeting + Client 30-Sep)*
```mermaid
flowchart LR
    G[GREEN: EMI paid on time] --> O[ORANGE: 1st EMI missed]
    O --> Y[YELLOW: 2nd EMI missed]
    Y --> R[RED: 3 consecutive EMIs missed]
    R --> SA[Super Admin approval]
    SA --> REL[Plot released to sale; refund processed]
    O & Y & R --> N[On every missed EMI: automatic notification to the Customer and to the Associate who brought the customer]
    SA --> REJ[If Super Admin rejects: plot stays with customer; EMI tracking continues]
```

*Figure 12 — Daily EMI check — scheduled system job (Derived)*
```mermaid
flowchart TD
    A["Daily scheduled job (e.g. 12:30 AM)"] --> B[Find EMI instalments whose due date has passed and are not fully paid]
    B --> C[Count consecutive missed EMIs per booking]
    C --> D[Set EMI indicator: 0 → Green · 1 → Orange · 2 → Yellow · 3 consecutive → Red]
    D --> E["Create notifications for customer + associate (on each new missed EMI)"]
    E --> F["If Red: create a plot-release approval request for the Super Admin (release only after approval)"]
    F --> G[Late payment penalty applied only if enabled in Settings]
```

### 10.9 Investor Onboarding, Sponsor Commission & Access

*Figure 13 — Investor onboarding with Sponsor Code and 5% sponsor commission (Meeting + Client 30-Sep)*
```mermaid
flowchart TD
    A["Company provides the Investor Form (issued from the company's ID)"] --> B["Investor fills the form (amount, details) + Sponsor Code, if invited by a Sponsor"]
    B --> C["Investor makes the payment (manual entry or online — Open Item)"]
    C --> D[Company receives and verifies the payment]
    D --> E[Super Admin issues User ID and Password to the investor]
    D --> S{Sponsor Code used?}
    S -- Yes --> SC["Sponsor earns 5% of the total investment amount (credited after verification)"]
    SC --> SP["Sponsor commission goes to Payout workflow (Generated → Paid)"]
    E --> D1["Investor Dashboard: Shows he is an investor · Amount invested · Returns (format from client)"]
    E --> D2["Explore Properties: All properties listed by Super Admin"]
    E --> D3["Show / Book / Sell: Same as a Property Advisor · Only if Super Admin grants the access"]
```

### 10.10 Online Payment (Payment Gateway)

*Figure 14 — Online payment sequence — Pay Now to receipt (v1.2)*
```mermaid
sequenceDiagram
    participant C as Customer / Investor
    participant W as Web App (server)
    participant R as Razorpay
    participant DB as Database

    C->>W: 1. Click "Pay Now" (EMI / booking)
    W->>R: 2. Create order (amount, receipt ref)
    C->>R: 3. Checkout: UPI / card / netbanking
    R->>W: 4. Webhook payment.captured + signature
    W->>W: 5. Verify signature on server (secret key)
    W->>DB: 6. Save payment, ledger, receipt no.
    W->>DB: 7. Update EMI status / colour
    W->>C: 8. PDF receipt + in-app notification
```

### 10.11 Role & Permission Access Flow

*Figure 15 — How the Super Admin gives access and how the system applies it (BRD + Meeting)*
```mermaid
flowchart TD
    A["Super Admin creates a Role and/or a user (User ID + Password)"] --> B["Super Admin ticks feature-level access (View / Add / Edit / Delete)"]
    B --> C["User logs in (Customer / Property Advisor / Investor / other roles)"]
    C --> D[System shows only the pages and tabs permitted for that role]
    D --> E["Data shown is limited by role (e.g. own data, or self + downline)"]
    E --> F["Every API call is checked again on the server (permission + row-level security)"]
```

---

## 11. User Use Cases

Each use case names the actor, the goal, the main steps and the result. FR references link to Section 9.

*Table 15 — Use cases by actor*

| UC | Actor | Use case | Main steps | Result / FRs |
| :--- | :--- | :--- | :--- | :--- |
| 01 | All users | Log in | Enter User ID + password → verified → dashboard for role | Session started · AUT-001 |
| 02 | Super Admin | Create role & user | Settings › Roles → tick View/Add/Edit/Delete → Create User → temporary password | User can log in · ROL-001..005 |
| 03 | Super Admin / Sales Admin | Add project & plots | Projects › Add → Properties › Add New Plot with attributes | Plots Available · PLT-001, 004 |
| 04 | Property Advisor / Sales Admin | Reserve and book a plot | Plot Layout → Reserve → customer + KYC → rate, discount, plan → booking amount | Receipt PDF; plot Booked · BKG-001..005 |
| 05 | Authorized user | Release expired reservation | Reservations → expired → Release Plot | Plot Available · BKG-002 |
| 06 | Accounts | Record a manual payment | Payments › Record Payment → mode, txn ref → Save | Receipt, ledger, EMI updated · ACC-002, 003 |
| 07 | Customer | Pay EMI online | Portal › My EMI Status → Pay Now → gateway → verified | Receipt + notification · PGW-002..004 |
| 08 | System | Daily EMI check | Find missed EMIs → set colour → notify customer + associate | EMI colour updated · EMI-001..003 |
| 09 | Super Admin | Approve Red EMI plot release | Payments › EMI Red Approvals → review → Approve / Reject with remark | Plot Available + refund, or stays · EMI-004, 006, 007 |
| 10 | Super Admin / Accounts | Cancel booking & refund | Booking › Cancel → refund = paid − commission − GST − govt fee → Mark Paid | Plot Available · CAN-001..003 |
| 11 | New associate | Join with Sponsor Code | Open Join Form → enter Sponsor Code + details → Submit | Placed under Sponsor · ASC-005 |
| 12 | System | Calculate commission on a sale | Seller direct % + leadership % to each upline rank | Payout Generated · COM-002..004 |
| 13 | System | Incentive on 100% target | At period end, check individual target → ₹3,000 × eligible plots | Incentive payout · COM-009 |
| 14 | Accounts / Management | Process payout | Payouts → Verify → Approve → Mark Payable → Mark Paid | Statement updated · PAY-001..004 |
| 15 | System / Management | Promote an associate | Criteria met → auto promotion (PA…RBM) or approval (ZBM review, EBP, CBP) | New rank + history · CAR-001..008 |
| 16 | Investor | Invest (with Sponsor Code) | Fill Investor Form (+ Sponsor Code) → pay → company verifies | Investment recorded · INV-002, 003, 010 |
| 17 | Accounts / Super Admin | Verify investor payment | Investors › Verify Payment → Received & Verified | Sponsor 5% generated · INV-011, COM-010 |
| 18 | Super Admin | Issue investor login | Investor List → Issue Login | Investor can log in · INV-004 |
| 19 | Investor | View investment & returns | Log in → Investor Dashboard | Amount + returns shown · INV-005 |
| 20 | Investor (if granted) | Book a plot | Explore Properties → Book (same as advisor) | Booking created · INV-008 |
| 21 | Customer | View bookings, EMI, receipts | Log in (mobile) → My Bookings / My EMI / My Receipts | Own data only · CPT-001..004 |
| 22 | Management / Super Admin | Review reports | Reports → filter → Export | Excel / PDF · RPT-001..003 |
| 23 | Super Admin | Configure rules | Settings › Commission Rules / Targets / Penalty / Gateway → Save | New values apply · SET-001..008 |
| 24 | All users | Read notifications | Bell → open → Mark as read | Unread count updated · NOT-004 |

---

## 12. Worked Examples

All figures below are the client's own (requirement note, meeting, Commission Structure sheet, 30-Sep notes). They are stored in Settings and can be changed.

### 12.1 Team Manager Dashboard (client's original note)

*Table 16 — TM dashboard example*

| Metric | Example value |
| :--- | :--- |
| Active SPA | 5 / 5 |
| PA Network | 50 / 50 |
| SPA Promoted to TM | 3 / 3 |
| Business Target | 300 / 500 Plots |
| Achievement | 60% |
| AGM Promotion Status | Eligible |

This matches the sheet's TM row: 5 active SPA and at least 60% of team target (`FR-CAR-004`, `006`).

### 12.2 Commission on a ₹1,00,000 Plot

*Table 17 — Commission examples (Meeting + Sheet)*

| Case | Who sells / upline present | Seller (direct) | Leadership to uplines | Total |
| :--- | :--- | :--- | :--- | :--- |
| **A** | SPA sells directly; no upline above him | SPA 6% = ₹6,000 | None | ₹6,000 |
| **B** | PA sells; upline SPA only (meeting example) | PA 4% = ₹4,000 | SPA 2% = ₹2,000 | ₹6,000 |
| **C** | PA sells; every rank SPA … CBP present above him | PA 4% = ₹4,000 | SPA ₹2,000 · TM ₹1,000 · AGM ₹1,000 · BM ₹500 · RBM ₹250 · ZBM ₹250 · EBP ₹250 · CBP ₹250 | ₹9,500 |

If a rank is missing in the chain (e.g. a PA directly under a TM), the rule is pending — Open Item 4. If the plot is cancelled later, commission already paid is not reversed (`FR-CAN-003`).

### 12.3 Incentive
> **Example — incentive (Sheet)**
> A PA's individual target is 10 plots in 6 months. He sells 10 eligible plots (100% achieved). Incentive = ₹3,000 per eligible plot sold. Whether this counts all eligible plots of the period (`10 × ₹3,000 = ₹30,000`) and what makes a plot "eligible" are to be confirmed — Open Item 7.

### 12.4 Investor with a Sponsor Code
> **Example — investor sponsor commission (Client 30-Sep + Meeting)**
> - An investor decides to invest ₹10 lakh (the client also gave ₹1 crore as an example) and enters SPA Amit's Sponsor Code in the Investor Form.
> - He makes the payment. Accounts marks it Received & Verified.
> - Only then the system generates Amit's sponsor commission: `5% of ₹10,00,000 = ₹50,000`, which goes through the payout workflow.
> - The Super Admin issues the investor's User ID and Password; he sees his ₹10 lakh investment and returns (format from client).
> - If the Super Admin has granted access, he can also show, book and sell properties like a Property Advisor.

### 12.5 Missed EMI (client's meeting example)

*Table 18 — Missed EMI example — booking ₹1,00,000 paid, EMI ₹20,000 / month*

| Event | EMI indicator | System action |
| :--- | :--- | :--- |
| EMI paid on time | Green | Normal tracking. |
| 1st month EMI missed | Orange | Notification to the customer and to the associate who brought him. |
| 2nd month EMI missed | Yellow | Notification to the customer and to the associate. |
| 3rd consecutive EMI missed | Red | Notification + approval request to the Super Admin. |
| Super Admin approves | Red → released | Plot returns to Available. Refund = paid amount minus commission, GST, government fee. |
| Super Admin rejects | Red (stays) | Plot stays with the customer; tracking continues. |

---

## 13. System Design

Technology stack and hosting were open in v1.1 (Open Item 8). The design below is `Proposed` for approval; the client has chosen **Supabase** for the database.

### 13.1 Architecture

*Figure 16 — System architecture (Proposed)*
```mermaid
flowchart TD
    subgraph Clients
        C1[Super Admin / Staff Web]
        C2[Property Advisor Web / Mobile]
        C3[Customer Portal Mobile-friendly]
        C4[Investor Portal Web / Mobile]
    end
    C1 & C2 & C3 & C4 -->|HTTPS TLS| WEB["Web Application — Next.js (React + TypeScript), responsive UI<br/>Pages & role-based menus · Server-side API routes (/api/v1/*) · Permission middleware<br/>Business logic: booking, receipts (PDF), EMI engine, commission & override, payouts, promotion"]
    WEB --> DB["Supabase Postgres<br/>all business data<br/>Row-Level Security"]
    WEB --> AUTH["Supabase Auth<br/>login, sessions,<br/>JWT, password hashing"]
    WEB --> STO["Supabase Storage<br/>KYC docs, receipts,<br/>signed URLs (private)"]
    WEB --> PGW["Razorpay Gateway<br/>orders, checkout,<br/>webhook (verified)"]
    DB & AUTH --> CRON["Scheduled jobs (pg_cron / cron)<br/>Daily EMI check · missed-EMI colour · notifications<br/>promotion check · off-site backup"]
    DB & STO --> BKP["Backups<br/>Supabase daily backups (Pro, 7 days)<br/>+ nightly off-site pg_dump (encrypted)"]
```

### 13.2 Technology Stack

*Table 19 — Technology stack (Proposed)*

| Layer | Choice | Why |
| :--- | :--- | :--- |
| **Frontend** | Next.js (React) + TypeScript + Tailwind CSS; responsive (desktop, tablet, mobile browser) | One code base for Admin, Advisor, Customer and Investor panels; mobile-friendly customer portal (FR-CPT-003) |
| **Charts / UI** | Chart library for the dashboard charts; Inter font; icon set | Matches the mockups (Section 17) |
| **Backend / API** | Next.js server API routes (`/api/v1`) with a permission middleware | Business rules (commission, EMI, refund) run on the server, never in the browser |
| **Database** | Supabase PostgreSQL with Row-Level Security | Client's choice; relational data with strong integrity |
| **Authentication** | Supabase Auth (hashed passwords, JWT sessions) | Secure, ready-made, supports User ID login mapping |
| **File storage** | Supabase Storage, private buckets, signed links | KYC documents and receipt PDFs |
| **PDF** | Server-side PDF generation | Money receipts, ledger and report exports |
| **Scheduled jobs** | `pg_cron` / scheduled function | Daily EMI check, incentive and promotion checks, backup |
| **Payments** | Razorpay (Orders API + Checkout + verified webhook) | UPI, cards, netbanking; no setup fee (Section 22) |
| **Code & CI** | Git repository; automated tests on every change | Quality gate before each weekly demo |

### 13.3 Data Model

*Figure 17 — Data model A — sales, accounts and investment (Proposed)*
```mermaid
flowchart LR
    Project -->|1:N| Plot
    Project -->|1:N| Investment
    Plot -->|1:N| Booking
    Booking -->|1:N| Customer
    Customer -->|1:N| Doc["Customer Document (KYC)"]
    Booking -->|1:N| EMI["EMI Instalment"]
    Booking -->|1:N| Payment
    EMI -->|0..1| RedApp["EMI Red Approval"]
    Payment -->|0..1| PG["PG Transaction (Razorpay)"]
    Payment -->|1:1| Receipt["Receipt (PDF)"]
    Receipt -->|posts| Ledger["Ledger Entry"]
    Investment -->|N:1| Investor
    Investment -->|sponsor| AssocRef["Associate (ref)"]
```
*(Booking also links to the selling Associate in Data model B.)*

*Figure 18 — Data model B — associates, commission, users and access (Proposed)*
```mermaid
flowchart LR
    BookRef["Booking (ref)"] -->|generates| Commission
    Commission -->|1:N| Associate
    Commission -->|N:1| Payout
    Payout -->|N:1| Incentive
    InvRef["Investment (ref)"] -->|sponsor 5%| Associate
    Associate -->|N:1| Rank
    Associate -->|Upline self N:1 via Sponsor Code| Associate
    Rank -->|1:1| RankCrit["Rank Criteria / Targets"]
    Associate --> RankHist["Rank History"]
    Associate -->|1:1| User["User (login)"]
    Role -->|N:1| User
    Role -->|1:N| RolePerm["Role Permission (module × V/A/E/D)"]
    User -->|1:N| Notification
    User -->|1:N| AuditLog["Audit Log"]
```

*Table 20 — Main tables (Proposed)*

| Table | Key fields | Linked to |
| :--- | :--- | :--- |
| `projects` · `plots` | name, location · plot_no, size, area, rate, facing, is_corner, premium, status | plots → project |
| `customers` · `customer_documents` · `nominees` | name, contact, gst (optional), source · doc type, file · nominee details | → customer |
| `bookings` | plot, customer, associate, rate, discount, plan (EMI / Full), status, reserved_until | plot, customer, associate |
| `emi_instalments` | booking, due_date, amount, paid_amount, status, colour | → booking |
| `emi_red_approvals` | booking, requested_at, decision, decided_by, remark | → booking, user |
| `payments` · `receipts` · `ledger_entries` | amount, mode, type, txn_ref, collected_by · receipt_no, pdf · debit, credit, balance | → booking / customer |
| `pg_transactions` | gateway order id, payment id, status, signature_verified | → payment |
| `refunds` · `project_expenses` | booking, paid, deductions, refund_amount · project, head, amount | → booking / project |
| `associates` · `ranks` · `rank_history` | code, sponsor_code, upline_id, rank · level, code, direct_pct, leadership_pct, review_period · from, to, date | self (upline), rank |
| `rank_criteria` | rank, team_structure, business_target, min_active_team, approval_required | → rank |
| `commissions` · `incentives` · `payouts` | booking, associate, type (direct / leadership / sponsor), pct, amount · period, plots, amount · stage history | → associate |
| `investors` · `investments` | investor details · amount, sponsor_associate, payment_status, verified_by | → project, associate |
| `users` · `roles` · `role_permissions` | user_id, status, must_change_password · role · module, view, add, edit, delete | user → role |
| `notifications` · `audit_logs` · `settings` · `masters` | user, type, link, read · actor, action, record, time · key/value · lists | → user |

---

## 14. API Specification (Feature-wise)

All APIs are under `/api/v1`, use HTTPS and JSON, and require a valid session except Login, the public Join Form and the gateway webhook. Every call is checked against the caller's role permission and row-level security. Endpoint names are `Proposed`.

### Authentication
| Method | Endpoint | Purpose | Who |
| :--- | :--- | :--- | :--- |
| POST | `/auth/login` | Login with User ID + password | Public |
| POST | `/auth/logout` | End session | All |
| POST | `/auth/change-password` | Change own password | All |
| GET | `/auth/me` | Profile, role, permissions, menu | All |

### Users, roles & audit
| Method | Endpoint | Purpose | Who |
| :--- | :--- | :--- | :--- |
| GET/POST | `/roles` | List / create roles | Super Admin |
| PUT | `/roles/{id}/permissions` | Save View/Add/Edit/Delete grid | Super Admin |
| GET/POST | `/users` | List / create users | Super Admin |
| POST | `/users/{id}/reset-password` · `/deactivate` | Reset / deactivate | Super Admin |
| GET | `/audit-logs` | Audit trail | Super Admin |

### Projects & plots
| Method | Endpoint | Purpose | Who |
| :--- | :--- | :--- | :--- |
| GET/POST | `/projects` | List / add project | Per permission |
| GET/POST | `/projects/{id}/plots` | List / add plots | Per permission |
| PATCH | `/plots/{id}` | Edit plot; block / unblock | Per permission |
| GET | `/projects/{id}/layout` | Layout with status colours | Per permission |

### Customers
| Method | Endpoint | Purpose | Who |
| :--- | :--- | :--- | :--- |
| GET/POST | `/customers` | Search / add customer | Per permission |
| GET/PATCH | `/customers/{id}` | Profile / edit | Per permission |
| POST | `/customers/{id}/documents` | Upload KYC / document | Per permission |
| GET | `/customers/{id}/ledger` | Ledger | Per permission |

### Bookings
| Method | Endpoint | Purpose | Who |
| :--- | :--- | :--- | :--- |
| POST | `/bookings/reserve` | Reserve plot | Per permission |
| POST | `/bookings/{id}/confirm` | Confirm booking + plan | Per permission |
| POST | `/bookings/{id}/release` | Release expired reservation | Authorized |
| GET | `/bookings` | List with filters | Per permission |
| POST | `/bookings/{id}/complete` | Registration / sale completion | Per permission |
| POST | `/bookings/{id}/cancel` | Cancel + refund calculation | Per permission |

### Payments, receipts, EMI
| Method | Endpoint | Purpose | Who |
| :--- | :--- | :--- | :--- |
| POST | `/payments` | Record manual payment | Accounts |
| GET | `/receipts/{id}/pdf` | Download receipt | Per permission |
| GET | `/emi?colour=&project=` | EMI / outstanding list | Per permission |
| GET | `/emi/red-approvals` | Red cases for approval | Super Admin |
| POST | `/emi/red-approvals/{id}/approve` · `/reject` | Decide plot release | Super Admin |
| POST | `/refunds/{id}/mark-paid` | Refund paid | Accounts |

### Payment gateway
| Method | Endpoint | Purpose | Who |
| :--- | :--- | :--- | :--- |
| POST | `/pg/orders` | Create gateway order for a due | Customer / staff |
| POST | `/pg/webhook` | Gateway callback; signature verified | Gateway only |
| GET | `/pg/transactions` | Reconciliation list | Accounts |

### Associates & team
| Method | Endpoint | Purpose | Who |
| :--- | :--- | :--- | :--- |
| GET/POST | `/associates` | Directory / add | Per permission |
| GET | `/associates/{id}/tree` | Downline tree | Self + downline |
| GET | `/sponsor/{code}` | Validate Sponsor Code | Public |
| POST | `/associates/join` | Join Form with Sponsor Code | Public |

### Commission, incentive, payout
| Method | Endpoint | Purpose | Who |
| :--- | :--- | :--- | :--- |
| GET | `/associates/{id}/statement` | Commission statement | Own / permission |
| GET | `/incentives` | Incentive list | Per permission |
| GET | `/payouts` | Payouts by stage | Per permission |
| POST | `/payouts/{id}/verify` · `/approve` · `/payable` · `/paid` | Move stage | Accounts / Management |

### Career & promotion
| Method | Endpoint | Purpose | Who |
| :--- | :--- | :--- | :--- |
| GET | `/associates/{id}/target-progress` | Target progress | Own / permission |
| GET | `/promotions` | Eligible / pending approval | Per permission |
| POST | `/promotions/{id}/approve` | Approve ZBM / EBP / CBP | Management |

### Investors
| Method | Endpoint | Purpose | Who |
| :--- | :--- | :--- | :--- |
| POST | `/investors` | Investor Form (+ Sponsor Code) | Staff / public link |
| GET | `/investors` | Investor list | Super Admin |
| POST | `/investments/{id}/verify` | Mark payment received & verified (creates 5%) | Accounts / Super Admin |
| POST | `/investors/{id}/issue-login` | Create investor login | Super Admin |
| GET | `/me/investor-dashboard` | Own investment & returns | Investor |

### Customer portal
| Method | Endpoint | Purpose | Who |
| :--- | :--- | :--- | :--- |
| GET | `/me/bookings` · `/me/emi` · `/me/receipts` | Own data | Customer |

### Dashboards & reports
| Method | Endpoint | Purpose | Who |
| :--- | :--- | :--- | :--- |
| GET | `/dashboard/admin` · `/dashboard/advisor` | Mockup widgets | Per role |
| GET | `/reports/{type}` | Sales, collection, outstanding, inventory, payout, team, accounts | Per permission |
| GET | `/reports/{type}/export?format=xlsx|pdf` | Export | Per permission |

### Notifications
| Method | Endpoint | Purpose | Who |
| :--- | :--- | :--- | :--- |
| GET | `/notifications` | List + unread count | All |
| POST | `/notifications/{id}/read` · `/read-all` | Mark read | All |

### Settings & masters
| Method | Endpoint | Purpose | Who |
| :--- | :--- | :--- | :--- |
| GET/PUT | `/settings/{commission|targets|incentive|penalty|gateway}` | Read / save settings | Super Admin |
| GET/POST | `/masters/{type}` | Master lists | Super Admin |

---

## 15. Notification Design

*Table 21 — Notification events*

| Event | Trigger | Recipients | Source |
| :--- | :--- | :--- | :--- |
| **EMI due (reminder)** | Daily job, before due date | Customer | BRD; recipient Derived |
| **EMI missed (each)** | Daily job | Customer + associate who brought him | Meeting |
| **Red EMI — approval needed** | 3rd consecutive miss | Super Admin | Client 30-Sep |
| **Plot released / kept** | Super Admin decision | Customer, associate | Derived |
| **Booking confirmed** | Booking saved | Customer, associate | BRD; recipients Derived |
| **Payment received** | Receipt generated | Customer | Derived |
| **Online payment failed** | Gateway status | Customer | v1.2 |
| **New joiner under you** | Join Form with your code | Sponsor | Derived |
| **Investor payment verified** | Verification | Sponsor (5% generated) | Client 30-Sep; Derived |
| **Target achieved / promotion** | Promotion check | Associate; approver for ZBM / EBP / CBP | BRD; Sheet |
| **Payout status change** | Stage moved | Associate; next approver | BRD; Derived |

> **Channel:** in-app (bell and list, updated in real time). SMS / WhatsApp are out of scope for now (`FR-NOT-003`); email is optional and depends on Open Item 13.

---

## 16. Security

*Table 22 — Security controls (v1.2 / Proposed)*

| ID | Control | How |
| :--- | :--- | :--- |
| **SEC-01** | Encrypted traffic | HTTPS (TLS) on all pages and APIs |
| **SEC-02** | Password safety | Hashed passwords, minimum strength, forced change on first login, lock after failed attempts |
| **SEC-03** | Role-based access | Permission check on every API call, not only hidden buttons |
| **SEC-04** | Row-level security | Database policies: advisors see own / downline, customers and investors see only their own records |
| **SEC-05** | Secure documents | KYC and receipts in private storage; time-limited signed links |
| **SEC-06** | Payment safety | Gateway signature / webhook verified on the server; no card data stored in Signature |
| **SEC-07** | Secrets | API keys only in server environment variables, never in the browser or code repository |
| **SEC-08** | Input validation | All inputs validated on the server; protection against SQL injection and cross-site scripting |
| **SEC-09** | Audit trail | Logins, financial entries, approvals, setting changes: who, what, when (BRD NFR) |
| **SEC-10** | Session control | Inactivity timeout; logout; token expiry |
| **SEC-11** | Rate limiting | Limits on login and public forms (Join, Investor) to stop abuse |
| **SEC-12** | Backups | Daily + off-site encrypted backups; monthly restore test (Section 22) |
| **SEC-13** | Financial integrity | Receipts never deleted; corrections by reversal entries; approvals recorded |

---

## 17. UI Design System — Emerald Luxury Theme

The theme, colours, font and sizes below are taken from the client's Signature mockup (theme panel `"Emerald Luxury (Recommended)"`). Values not shown on the mockup are marked `Proposed`.

*Table 23 — Theme colours (Mockup)*

| Name | Hex | Used for |
| :--- | :--- | :--- |
| **Sidebar** | `#12372A` | Sidebar background (Primary colours) |
| **Primary** | `#1F6F54` | Primary buttons, charts, links, icons (Primary colours) |
| **Accent (Gold)** | `#D4AF37` | Active menu item, New Booking button, highlights (Primary colours) |
| **Page Background** | `#F7F8F4` | Page background (Background) |
| **Card Background** | `#FFFFFF` | Cards, tables, forms (Background) |
| **Main Text** | `#1F2937` | Headings and body text (Text colours) |
| **Secondary Text** | `#6B7280` | Labels, hints, sub-text (Text colours) |
| **Success** | `#16A34A` | Paid, Available, success messages (Status colours) |
| **Pending** | `#F59E0B` | Partial / pending items (Status colours) |
| **Alert** | `#DC2626` | Overdue, errors, danger actions (Status colours) |
| **Info** | `#2563EB` | Info messages, Reserved, Pending badge (Status colours) |

*Table 24 — Font family and sizes (Mockup)*

| Element | Font | Size / weight |
| :--- | :--- | :--- |
| **Font family** | **Inter** (recommended in the mockup); fallback: `system-ui, Segoe UI, Roboto, Arial` | — |
| **Page heading** | Inter | `24px / 600` |
| **Section title** | Inter | `18px / 600` |
| **Card title** | Inter | `15–16px / 600` |
| **Normal text** | Inter | `14px / 400` |
| **Label** | Inter | `13px / 500` |
| **Table text** | Inter | `13–14px / 400` |
| **Button** | Inter | `14px / 600` |
| **KPI number (Proposed)** | Inter | `28px / 700` (as drawn on the dashboard cards) |
| **Mobile input text (Proposed)** | Inter | `16px` (prevents zoom on phones) |

*Table 25 — Plot status and EMI indicator colours*

| Name | Hex | Used for |
| :--- | :--- | :--- |
| **Available** | `#16A34A` | Plot status (Mockup donut) |
| **Reserved** | `#2563EB` | Plot status (Mockup donut) |
| **Booked** | `#D4AF37` | Plot status — not on the mockup donut; gold proposed (`Proposed`) |
| **Sold** | `#DC2626` | Plot status (Mockup donut) |
| **Blocked** | `#6B7280` | Plot status (Mockup donut) |
| **Cancelled** | `#F87171` | Plot status (Mockup donut, light red; hex `Proposed`) |
| **EMI Green** | `#16A34A` | EMI paid on time |
| **EMI Orange** | `#F97316` | 1st EMI missed (hex `Proposed`) |
| **EMI Yellow** | `#FACC15` | 2nd EMI missed (hex `Proposed`) |
| **EMI Red** | `#DC2626` | 3 consecutive EMIs missed |

*Table 26 — Layout and component style (Mockup)*

| UI element | Style (from mockup) |
| :--- | :--- |
| **Sidebar** | Dark emerald (`#12372A`), gold SIGNATURE logo on top, white menu text with icons, active item in gold, "Building Better Tomorrow" artwork at the bottom |
| **Top bar** | White; search box, gold "+ New Booking" button, bell with red count, messages icon, profile photo with name and role |
| **KPI cards** | White cards with rounded corners and soft shadow; round tinted icon; big number; green "this month" change |
| **Payment status badges** | Paid (green), Partial (amber), Pending (blue), Overdue (red) — soft background with coloured text |
| **Charts** | Emerald bars for bookings, gold line for revenue; donut for plot status and collection |
| **Buttons** | Primary emerald; gold for New Booking / View Project; outline for secondary; red for danger actions (with confirmation) |
| **Tables** | Header row in light grey, 13–14px text, eye icon for view, three-dot menu for actions |

---

## 18. Non-Functional Requirements

*Table 27 — Non-functional requirements*

| Category | Requirement |
| :--- | :--- |
| **Security** | Role-based access on every module; KYC and customer documents stored securely; audit trail on financial transactions (who collected, when, receipt no.). Details in Section 16. |
| **Performance** | Plot layout and dashboards load within an acceptable time for the expected load (target set once users are confirmed — Open Item 16); proposed goal: under 3 seconds on a normal 4G connection. |
| **Availability** | Available during business hours at minimum; production on a paid plan so the database is never paused (Section 22). |
| **Usability** | Screens usable by non-technical sales and associate staff with minimal training; theme as in Section 17. |
| **Mobile access** | Customer portal viewable on a mobile phone (Meeting). Proposed: responsive web; native app is Open Item 11. |
| **Scalability** | New projects, ranks, roles, commission rules and targets are added from Settings without code changes. |
| **Auditability** | Every financial transaction traceable through the linkage in Section 10.3. |
| **Data backup** | Daily backup and off-site copies; restore tested monthly (Section 22). |

---

## 19. Out of Scope (Current Phase)

- **SMS / WhatsApp delivery** — can be added later as a separate chargeable service. Messages are in-app for now.
- **Data migration from any legacy system** — only if separately confirmed.
- **Native Android / iOS app** — not included unless confirmed (Open Item 11); the web app works on mobile browsers.
- **Moved into scope in v1.2:** online payment gateway (Module PGW).

---

## 20. Open Items — To Be Finalized

*Table 28 — Open items*

| # | Item | What is needed |
| :--- | :--- | :--- |
| 1 | Investor page format, return calculation, payout frequency | Client to provide the format mentioned in the meeting. |
| 2 | Investor payment mode | Manual entry (default) or online gateway. |
| 3 | Commission for an investor who himself sells a property | Whether any commission applies. |
| 4 | Leadership commission when a rank is missing in the upline chain | E.g. PA directly under TM: TM gets 1% (his leadership %) or 3% (difference 7% − 4%)? |
| 5 | Values of targets marked `*` and EBP / CBP direct % | Team, Area, Business, Regional, Zonal targets; EBP/CBP "as per company policy". |
| 6 | Reading of the promotion criteria | Confirm the criteria in each row are for moving to the next rank, and that the sheet (SPA: 60 plots, 10 PA, 8 active) replaces the meeting value (50 plots in 6 months). |
| 7 | Definitions | "Active" associate, "eligible sale / plot" (promotion and incentive), "develop eligible juniors"; incentive paid on all eligible plots of the period? |
| 8 | Who gets a Sponsor Code | All ranks or SPA and above — for team joining and for investor referral. |
| 9 | Investor sponsor 5% | Also on later top-up investments by the same investor? Paid through the normal payout workflow? |
| 10 | Follow-ups, Customer Sources, Communication menu (mockup) | Confirm follow-ups are in scope; confirm what Communication should do beyond notifications. |
| 11 | Platform | Responsive web (proposed) or also a native mobile app. |
| 12 | Associate self-registration | Can log in immediately, or after Super Admin approval? |
| 13 | Forgot password | Super Admin reset only, or self-service by email / OTP (needs an email / SMS service). |
| 14 | Payment gateway details | Which payments go online; who bears the 2% + GST fee; client's Razorpay business account and KYC. |
| 15 | Hosting option and domain | Choose Option B or C (Section 22) and the domain name. |
| 16 | Expected users / scale | Approximate concurrent users, associates, customers. |
| 17 | Data migration | Whether legacy data must be migrated. |
| 18 | Refund of online payments | Manual bank transfer or refund through the gateway. |

*Table 29 — Items resolved since v1.1*

| v1.1 open item | Status in v1.2 |
| :--- | :--- |
| **AGM expansion and rules** | Resolved — Area Growth Manager; full rules in Section 5 (Sheet). |
| **Override scope (levels)** | Resolved — leadership % defined for every rank (Sheet); only the missing-rank rule remains (Item 4). |
| **Rank table values (PA → SPA target, TM / AGM commission)** | Resolved — Section 5 (Sheet); only `*` targets and EBP/CBP % remain (Item 5). |
| **Red EMI: automatic or after confirmation** | Resolved — released only after Super Admin approval (Client 30-Sep). |
| **Technology stack and hosting** | Proposed in Sections 13 and 22; client to approve (Item 15). |

---

## 21. Assumptions & Dependencies

- Where newer client inputs update older ones, this SRS follows the newest: **30-Sep inputs** over the **meeting**, and the **meeting** over the **BRD**. The BRD will be updated to match.
- Commission works as fixed rank-wise direct % plus leadership % set in Settings (not each associate splitting his own commission).
- All percentages, amounts and targets (4% … 9%, leadership %, ₹3,000 incentive, 5% investor sponsor) are the client's current values and configurable.
- The EMI colour indicator is separate from the plot status.
- Mockup numbers are sample data; mockup layout, menus, colours and fonts are design direction.
- Items marked `Derived` or `Proposed` are recommendations for client validation.
- Hosting, domain, database plan and payment-gateway charges are paid to the providers and are separate from development, maintenance and enhancement fees (see the Phase-wise Plan, Section 8).
- Development order follows the Phase-wise Development & Implementation Plan, with this SRS as the scope reference.

---

## 22. Server Setup, Free Tier & Costing Comparison

Prices were checked on the providers' pricing pages and published guides in September 2026. They are billed in USD and can change; INR figures use an assumed rate of ₹88 per US$ for estimation only.

### 22.1 Database — Supabase Plans

*Table 30 — Supabase plan comparison*

| | Free | Pro (recommended for go-live) | Team |
| :--- | :--- | :--- | :--- |
| **Price** | $0 | $25 / month (≈ ₹2,200) | $599 / month |
| **Database size** | 500 MB | 8 GB included, then $0.125 per GB | As Pro |
| **File storage (KYC, receipts)** | 1 GB | 100 GB included, then $0.021 per GB | As Pro |
| **Monthly active users** | 50,000 | 100,000 | As Pro |
| **Bandwidth (egress)** | 5 GB | 250 GB, then $0.09 per GB | As Pro |
| **Automatic backups** | None | Daily, kept 7 days | Daily, kept 14 days |
| **Pausing** | Paused after 1 week of inactivity | Never paused | Never paused |
| **Support** | Community | Email | Priority + SLA |
| **Add-on: Point-in-Time Recovery** | — | $100 / month per 7 days retention (optional) | Optional |

*Table 31 — Database sizing estimate (Proposed)*

| Need | Estimate for Signature | Plan impact |
| :--- | :--- | :--- |
| **Business data (plots, bookings, EMIs, receipts, commissions)** | Text rows are small; hundreds of MB would hold many years of records | Free 500 MB enough for development |
| **KYC documents and PDFs** | ~3 MB per customer (3 scanned documents) + ~0.1 MB per receipt | Free 1 GB ≈ 300 customers → Pro (100 GB) needed for live use |
| **Backups** | Business and financial data must never be lost | Free has none → Pro + off-site copy |
| **Always available** | Daily use by staff and customers | Free can pause → Pro |

### 22.2 Application Hosting Options

*Table 32 — Hosting comparison*

| Provider / plan | Price | Commercial use | Notes |
| :--- | :--- | :--- | :--- |
| **Vercel Hobby** | Free | **Not allowed** | Personal projects only — cannot be used for Signature live |
| **Vercel Pro** | $20 per user / month | Yes | Best fit for Next.js; 1 TB transfer included; usage billed above that |
| **Netlify Free** | Free (credit-based) | Yes | Good for development / staging; production deploys use credits |
| **Cloudflare Pages / Workers** | Free; paid from $5 / month | Yes | Very cheap; Next.js needs an adapter; per-request CPU limits |
| **DigitalOcean Droplet (VPS)** | $6 / month (1 GB) · $12 (2 GB) | Yes | Fixed price; we manage server updates; backups +20% |

### 22.3 Setup Options & Monthly Cost

*Figure 19 — Three setup options*
- **Option A — Free start:** Supabase Free + Netlify / Cloudflare free (development & UAT only) → **₹0 / month**
- **Option B — Recommended:** Supabase Pro + Vercel Pro (1 seat) — managed, least effort → **$45 = ₹3,960 / month**
- **Option C — Lower cost:** Supabase Pro + DigitalOcean 2 GB VPS (app only; data in Supabase) → **$37 = ₹3,256 / month**

*(USD prices checked Sept 2026; ₹ at 88 per US$.)*

*Table 33 — Setup options (₹ approx. at ₹88 per US$)*

| Option | What is included | Cost per month | Use |
| :--- | :--- | :--- | :--- |
| **A — Free** | Supabase Free + Netlify / Cloudflare free | **₹0** | Development and weekly demos only |
| **B — Recommended** | Supabase Pro + Vercel Pro | **≈ ₹3,960 ($45)** | Go-live; easiest to run |
| **C — Lower cost** | Supabase Pro + DigitalOcean 2 GB server | **≈ ₹3,256 ($37)** | Go-live; server managed by us |

*Table 34 — Other costs*

| Other cost | Price |
| :--- | :--- |
| **Payment gateway (Razorpay)** | 2% + GST on each online payment; no fixed fee (EMI / corporate / Amex cards: 3% + GST) |
| **Domain name** | About ₹800–1,500 per year |
| **Minute-level database restore (optional)** | $100 ≈ ₹8,800 per month — normally not needed |

### 22.4 Database Backup Plan

*Figure 20 — Backup flow (Proposed)*
```
Supabase DB (production) → Nightly job pg_dump (logical) + Storage file sync → Encrypt & upload off-site storage (separate account) → Retention: 7 daily · 4 weekly · 6 monthly
```
*(Pro plan adds Supabase's own daily backups (7-day retention, restore from dashboard). A test restore is done once a month to a separate project to prove backups work.)*

*Table 35 — Backup plan*

| Stage | What is backed up | Where / how often | Cost |
| :--- | :--- | :--- | :--- |
| **Development (Free plan)** | Database (`pg_dump`) | Nightly automated job to encrypted off-site storage | ₹0 (free allowances) |
| **Production (Pro plan)** | Database — Supabase native | Daily, kept 7 days, restore from dashboard | Included in $25 |
| **Production** | Database — off-site copy | Nightly encrypted dump; keep 7 daily, 4 weekly, 6 monthly | ₹0 – small storage fee |
| **Production** | KYC files and receipt PDFs (not in native backup) | Weekly sync to off-site storage | ₹0 – small storage fee |
| **Production** | Restore test | Monthly restore into a separate project to prove backups work | Part of maintenance |

---

## 23. Appendix A — Requirement ID Index

*Table 36 — Requirement ID index*

| FR-ID range | Module | Section | # FRs |
| :--- | :--- | :--- | :--- |
| `FR-PLT-001` to `007` | Plot Inventory, Layout & Status | 9.1 | 7 |
| `FR-BKG-001` to `007` | Plot Booking Workflow | 9.2 | 7 |
| `FR-CRM-001` to `006` | Customer CRM | 9.3 | 6 |
| `FR-CPT-001` to `004` | Customer Portal (Customer Login) | 9.4 | 4 |
| `FR-ACC-001` to `008` | Accounts, Money Receipt & Customer Ledger | 9.5 | 8 |
| `FR-EMI-001` to `007` | EMI Tracking & Plot Recovery | 9.6 | 7 |
| `FR-CAN-001` to `003` | Cancellation Management | 9.7 | 3 |
| `FR-ASC-001` to `007` | Associate & Hierarchy Management | 9.8 | 7 |
| `FR-ROL-001` to `005` | Dynamic Roles & Permissions | 9.9 | 5 |
| `FR-SLS-001` | Sales Tracking | 9.10 | 1 |
| `FR-COM-001` to `010` | Commission System | 9.11 | 10 |
| `FR-PAY-001` to `004` | Payout System & Statement | 9.12 | 4 |
| `FR-CAR-001` to `008` | Career, Promotion & Target Tracking | 9.13 | 8 |
| `FR-INV-001` to `011` | Investor Management | 9.14 | 11 |
| `FR-RPT-001` to `005` | Reports & Dashboard | 9.15 | 5 |
| `FR-NOT-001` to `005` | Notifications | 9.16 | 5 |
| `FR-SET-001` to `008` | Settings & Masters (Admin Configuration) | 9.17 | 8 |
| `FR-AUT-001` to `008` | Authentication (new in v1.2) | 9.18 | 8 |
| `FR-PGW-001` to `008` | Payment Gateway (new in v1.2) | 9.19 | 8 |
| **Total** | | | **122** |

---

## 24. Approval

This SRS is submitted for client review and sign-off. Once approved it becomes the development baseline. Any change request (enhancement) will be logged, estimated in hours and charged at ₹500 per hour after the client approves the estimate.

| | Name | Signature | Date |
| :--- | :--- | :--- | :--- |
| **Prepared for** | | | |
| **Approved by** | | | |

