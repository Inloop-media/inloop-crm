-- The bell's list: every notification the CRM sends is kept here for each person, so it can be read later.
-- Run once in Supabase → SQL Editor → New query → paste → Run. Safe to run again.
-- Chat messages are not kept (Chat has its own unread number). Rows older than 60 days are removed by the daily cron.
create table if not exists notifications (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references members (id) on delete cascade,
  title text not null,
  body text not null default '',
  url text not null default '/',
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index if not exists notifications_member_idx on notifications (member_id, created_at desc);
create index if not exists notifications_unread_idx on notifications (member_id, created_at desc) where read_at is null;
create index if not exists notifications_created_idx on notifications (created_at);

alter table notifications enable row level security;
