-- Campaigns under a brand (e.g. Rayve's winter launch). A task can belong to one campaign, so the Tasks page
-- shows how far each campaign's work has got. Deleting a campaign keeps its tasks (they just lose the campaign).
create table if not exists campaigns (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references brands (id) on delete cascade,
  name text not null,
  starts_on date,
  ends_on date,
  status text not null default 'active' check (status in ('active', 'done')),
  created_by uuid references members (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists campaigns_brand_idx on campaigns (brand_id);
alter table campaigns enable row level security;

alter table tasks add column if not exists campaign_id uuid references campaigns (id) on delete set null;
create index if not exists tasks_campaign_idx on tasks (campaign_id);
