-- 055: Breaks, idle clock-outs, and what someone is doing right now (Work activity trial).
-- Run once in Supabase → SQL Editor → New query → paste → Run. Safe to run again.

-- Why a stretch of work ended. null: Clock out was pressed (or it hit its limit). 'idle': no mouse or keyboard for
-- 5 minutes. 'lunch' or 'break': on a break, back when the next stretch starts.
alter table activity_shifts add column if not exists ended_by text;

-- The app or website in front right now, only while clocked in. One value, overwritten: no history is kept.
-- now_kind: 'app', 'site' or 'idle'. now_at: since when.
alter table activity_people add column if not exists now_kind text;
alter table activity_people add column if not exists now_name text;
alter table activity_people add column if not exists now_at timestamptz;
