-- 047: Google Maps lead bot (Bots → Google Maps leads). Search a category in an area ("cafes" in "Noida
-- Sector 18"), get up to N businesses with their phone, email, website and address. Results land in
-- `prospects` like the other lead bots; these columns hold the business details.
-- Run once in Supabase → SQL Editor, after 041. Safe to run again.

alter table prospects add column if not exists phone text not null default '';
alter table prospects add column if not exists email text not null default '';
alter table prospects add column if not exists website text not null default '';
alter table prospects add column if not exists address text not null default '';
alter table prospects add column if not exists category text not null default '';
alter table prospects add column if not exists rating numeric(3, 1);
alter table prospects add column if not exists reviews int not null default 0;
