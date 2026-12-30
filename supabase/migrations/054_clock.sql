-- 054: Clock in and clock out (Work activity trial). A computer's time counts only between the two.
-- Run once in Supabase → SQL Editor → New query → paste → Run. Safe to run again. Older than 90 days: removed by the daily cron.

-- One row per stretch of work: clocking out for lunch and back in makes two. day is the Indian date of in_at.
create table if not exists activity_shifts (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references members (id) on delete cascade,
  day date not null,
  in_at timestamptz not null default now(),
  out_at timestamptz
);
create index if not exists activity_shifts_member_day_idx on activity_shifts (member_id, day);
-- Two quick presses can't clock someone in twice
create unique index if not exists activity_shifts_open_idx on activity_shifts (member_id) where out_at is null;

alter table activity_shifts enable row level security;
