-- 048: Daily work report (Admin → Daily report). Every day at 8 PM IST the CRM saves what each person did:
-- tasks submitted / approved, in progress, late, with their manager, on hold (with the reason). Once saved,
-- that day's report doesn't change. One row per day; `data` is the whole report.
-- Run once in Supabase → SQL Editor. Safe to run again.

create table if not exists daily_reports (
  day date primary key,
  data jsonb not null,
  locked_at timestamptz not null default now()
);

alter table daily_reports enable row level security;
