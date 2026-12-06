-- 044: three planning upgrades. Run once in Supabase → SQL Editor → New query → paste → Run, after 042/043. Safe to run again.
--   1. leads.services   a lead can want several services. The app keeps them in `service` as "A, B";
--                       `services` is the same list as an array, kept in sync by Postgres (for filters / reports).
--   2. brand_dates      each brand's important dates (festivals, launches, anniversaries) — shown on its content calendar.
--   3. calendar_months  review & approval of a brand's monthly calendar: the strategist sends it for review,
--                       the reviewer approves it (or asks for changes). Tasks are assigned only from approved months.

-- 1. Several services per lead
alter table leads add column if not exists services text[]
  generated always as (case when coalesce(service, '') = '' then '{}'::text[] else string_to_array(service, ', ') end) stored;
create index if not exists leads_services on leads using gin (services);

-- 2. Important dates per brand (yearly = repeats every year on the same day, e.g. the brand's anniversary)
create table if not exists brand_dates (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references brands (id) on delete cascade,
  date date not null,
  title text not null,
  kind text not null default 'other' check (kind in ('festival', 'launch', 'anniversary', 'sale', 'other')),
  yearly boolean not null default false,
  note text not null default '',
  created_by uuid references members (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists brand_dates_brand on brand_dates (brand_id, date);
alter table brand_dates enable row level security;

-- 3. Monthly calendar review (one row per brand per month, month = 'YYYY-MM')
create table if not exists calendar_months (
  brand_id uuid not null references brands (id) on delete cascade,
  month text not null check (month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  status text not null default 'draft' check (status in ('draft', 'in_review', 'changes', 'approved')),
  submitted_by uuid references members (id) on delete set null,
  submitted_at timestamptz,
  reviewer_id uuid references members (id) on delete set null,
  reviewed_by uuid references members (id) on delete set null,
  reviewed_at timestamptz,
  note text not null default '',
  updated_at timestamptz not null default now(),
  primary key (brand_id, month)
);
alter table calendar_months enable row level security;
