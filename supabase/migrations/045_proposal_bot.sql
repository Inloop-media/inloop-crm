-- 045: the Proposal bot on its own (Bots → Proposal bot), like the standalone CRL bot.
-- Fill in the brief, commercials and documents → the Mac worker builds the proposal deck → the PDF shows up there.
-- Nothing here touches leads or the lead `jobs` queue. Run once in Supabase → SQL Editor, after 038. Safe to run again.

alter table bot_runs drop constraint if exists bot_runs_bot_check;
alter table bot_runs add constraint bot_runs_bot_check check (bot in ('crl', 'proposal'));

-- A proposal run has no identity / content PDF pair; its inputs live in `input`
alter table bot_runs alter column identity_path drop not null;
alter table bot_runs alter column content_path drop not null;

-- input:    { brand, client, service, budget, location, brief, details, commercials, crl_url,
--             docs: [{ kind, name, path }], links: [{ kind, url }] }
-- files:    the finished deck(s): [{ path, name, size }]
-- feedback: "Ask for changes" text — the bot edits the last deck with it (revision goes up by one)
alter table bot_runs add column if not exists input jsonb not null default '{}'::jsonb;
alter table bot_runs add column if not exists files jsonb not null default '[]'::jsonb;
alter table bot_runs add column if not exists feedback text not null default '';
alter table bot_runs add column if not exists revision int not null default 1;
create index if not exists bot_runs_bot_idx on bot_runs (bot, created_at desc);
