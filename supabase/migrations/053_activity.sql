-- 053: Work activity (trial). Each person's laptop runs ActivityWatch; a small sender posts the day's totals here.
-- Only app names, website names (canva.com, never the full link) and seconds are kept. No page titles, no screenshots.
-- Run once in Supabase → SQL Editor → New query → paste → Run. Safe to run again. Days older than 90 days are removed by the daily cron.

-- Who is in the trial. Nothing is accepted from anyone until they have agreed on their own page (agreed_at).
create table if not exists activity_people (
  member_id uuid primary key references members (id) on delete cascade,
  token_hash text unique,
  agreed_at timestamptz,
  last_seen_at timestamptz,
  added_at timestamptz not null default now()
);

-- One row per person, day and computer. items: [["app","Photoshop",3600],["site","canva.com",900]]
create table if not exists activity_days (
  member_id uuid not null references members (id) on delete cascade,
  day date not null,
  device text not null,
  active_s integer not null default 0,
  total_s integer not null default 0,
  first_at timestamptz,
  last_at timestamptz,
  items jsonb not null default '[]',
  updated_at timestamptz not null default now(),
  primary key (member_id, day, device)
);
create index if not exists activity_days_day_idx on activity_days (day);

-- What an app or website counts as: 1 productive, 0 neutral, -1 unproductive.
-- team is a group's id, or 'all' for everyone. A team's own rule wins over 'all'.
create table if not exists activity_rules (
  kind text not null check (kind in ('app', 'site')),
  name text not null,
  team text not null default 'all',
  rating smallint not null check (rating in (-1, 0, 1)),
  primary key (kind, name, team)
);

-- "I was on a shoot": days when the computer doesn't tell the story.
create table if not exists activity_away (
  member_id uuid not null references members (id) on delete cascade,
  day date not null,
  reason text not null,
  primary key (member_id, day)
);

alter table activity_people enable row level security;
alter table activity_days enable row level security;
alter table activity_rules enable row level security;
alter table activity_away enable row level security;
