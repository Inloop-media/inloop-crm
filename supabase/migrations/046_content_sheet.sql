-- 046: Content Sheet (Content calendar → Sheet). A spreadsheet view of the calendar: one tab per brand
-- (its rows ARE the calendar posts), an "All brands" tab, and free tabs people add themselves for drafts.
-- Every change made through the sheet is recorded in calendar_changes, so anything can be traced / put back.
-- Run once in Supabase → SQL Editor. Safe to run again.

-- Free tabs ("Ideas", "Draft – January"…): not tied to the calendar until rows are moved to a brand
create table if not exists sheet_tabs (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  position int not null default 0,
  created_by uuid references members(id) on delete set null,
  created_at timestamptz not null default now()
);

-- Rows of a free tab. data = the same fields as a calendar post:
-- { publish_on, kind, platform, title, notes, creative_brief, creative_direction, caption_direction,
--   caption, cta_objective, extra: [{ label, value }] }
create table if not exists sheet_rows (
  id uuid primary key default gen_random_uuid(),
  tab_id uuid not null references sheet_tabs(id) on delete cascade,
  position int not null default 0,
  data jsonb not null default '{}'::jsonb,
  created_by uuid references members(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists sheet_rows_tab_idx on sheet_rows (tab_id, position);

-- What changed on the calendar from the sheet: action = add | edit | delete | move
create table if not exists calendar_changes (
  id uuid primary key default gen_random_uuid(),
  item_id uuid,
  brand_id uuid references brands(id) on delete cascade,
  member_id uuid references members(id) on delete set null,
  action text not null,
  field text not null default '',
  before jsonb,
  after jsonb,
  created_at timestamptz not null default now()
);
create index if not exists calendar_changes_brand_idx on calendar_changes (brand_id, created_at desc);

-- Server-only (service role), like the rest of the CRM
alter table sheet_tabs enable row level security;
alter table sheet_rows enable row level security;
alter table calendar_changes enable row level security;
