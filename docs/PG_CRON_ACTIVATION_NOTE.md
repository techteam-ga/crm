# pg_cron activation note (PREPARED ONLY: pg_cron stays OFF)

Status: **nothing here is applied or scheduled.** Activation needs a separate explicit approval at run time and a database where the `pg_cron` extension is available (hosted DEV today: NOT installed; `REAL SUPABASE VALIDATED: NO`).

## What the schedule runs
`public.rpc_run_emi_daily_check()` (service role only) runs `app.run_emi_daily_check(today in India)`. Since Finance Phase 2-3 that single run also:
- charges the late penalty, only while `finance.penalty_enabled` is true (`app.apply_late_penalties`);
- records Orange / Yellow / Red transitions and creates Red approval requests;
- through database triggers, creates the notifications "EMI payment missed" (customer + associates) and "Red EMI approval needed" (approvers).

So with pg_cron OFF, none of those happen automatically (they happen when the check is run by hand). The run is idempotent per date and refuses to move backwards.

## Activation steps (when approved)
1. Confirm `pg_cron` is enabled on the target project (Supabase dashboard > Database > Extensions) and that the time zone note below is understood.
2. Confirm the placeholder schedule `emi.daily_check_cron` (default `0 19 * * *` UTC = 00:30 India time; the SRS only says "e.g. 12:30 AM").
3. Add ONE new forward-only migration, sorted after the latest, containing only:
   ```sql
   create extension if not exists pg_cron;
   select public.rpc_schedule_emi_daily_check();   -- reads emi.daily_check_cron, schedules job 'signature-emi-daily-check'
   ```
   (`rpc_schedule_emi_daily_check` already exists from `20261108100000_emi_mechanics.sql`; it returns a message and schedules nothing when pg_cron is missing.)
4. Verify: `select * from cron.job;` shows `signature-emi-daily-check`; after the first run `emi_check_runs` has today's row; penalties (if enabled) and notifications appear.
5. Rollback: `select cron.unschedule('signature-emi-daily-check');` (history rows are append-only and stay).

## Before activating
- Decide the penalty placeholders (CD-9) or keep `finance.penalty_enabled` = false.
- UAT of the EMI automation and the notification recipients with actual accounts (still OPEN).
