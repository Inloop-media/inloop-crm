-- 042: Real-estate bot. Newly registered RERA projects (UP: Noida, Ghaziabad · Haryana: Gurugram, Faridabad)
-- land in `prospects` (bot = 'rera') with the builder's public contact; "Make lead" turns one into a lead.
alter table prospects add column if not exists email text not null default '';
alter table prospects add column if not exists phone text not null default '';
alter table prospects add column if not exists location text not null default '';
alter table prospects add column if not exists extra jsonb not null default '{}';
