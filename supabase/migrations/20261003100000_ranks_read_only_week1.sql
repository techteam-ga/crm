-- SIGNATURE · Milestone 4 · Migration 10 — ranks are READ-ONLY for end users in Week 1.
-- Refs: FR-SET-008, SRS Table 7; Open Items 4–7 (percentages, targets, review periods, promotion criteria).
-- The nine ranks are fixed by the client's Commission Structure sheet and their percentage / target / review-period
-- columns are deliberately NULL until the client resolves the open items. The Milestone-2 policies let any `masters`
-- editor change them straight through the API; that would allow unconfirmed business values to be entered, so the
-- write path is closed. A later migration (Week 4, SET-001..003, with its own permission module and validation)
-- re-opens controlled editing. The service role (migrations/seed/server) is unaffected.
drop policy ranks_insert on public.ranks;
drop policy ranks_update on public.ranks;
revoke insert, update on public.ranks from authenticated;
