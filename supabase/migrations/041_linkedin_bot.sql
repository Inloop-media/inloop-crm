-- 041: LinkedIn lead bot. Searches LinkedIn posts (Apify, no login) for people asking for an agency / website /
-- marketing; the good ones land in `prospects`, and "Make lead" turns one into a normal lead.

-- Each bot's settings (keywords, how many posts, run every day…)
create table if not exists bot_config (
  bot text primary key,
  settings jsonb not null default '{}',
  updated_at timestamptz not null default now()
);

-- Every search run
create table if not exists lead_bot_runs (
  id uuid primary key default gen_random_uuid(),
  bot text not null default 'linkedin',
  apify_run_id text,
  dataset_id text,
  status text not null default 'running' check (status in ('running', 'done', 'failed')),
  queries text[] not null default '{}',
  found int not null default 0,
  added int not null default 0,
  cost_usd numeric(10, 4) not null default 0,
  error text,
  auto boolean not null default false,
  created_by uuid references members (id) on delete set null,
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
create index if not exists lead_bot_runs_bot on lead_bot_runs (bot, created_at desc);

-- What the bots found
create table if not exists prospects (
  id uuid primary key default gen_random_uuid(),
  bot text not null default 'linkedin',
  external_id text not null,
  name text not null default '',
  headline text not null default '',
  profile_url text not null default '',
  post_url text not null default '',
  post_text text not null default '',
  posted_at timestamptz,
  likes int not null default 0,
  comments int not null default 0,
  status text not null default 'new' check (status in ('new', 'lead', 'skipped')),
  lead_id uuid references leads (id) on delete set null,
  run_id uuid references lead_bot_runs (id) on delete set null,
  acted_by uuid references members (id) on delete set null,
  acted_at timestamptz,
  created_at timestamptz not null default now(),
  unique (bot, external_id)
);
create index if not exists prospects_bot_status on prospects (bot, status, posted_at desc);

alter table bot_config enable row level security;
alter table lead_bot_runs enable row level security;
alter table prospects enable row level security;
