-- 043: Chat — LOOP's own Slack-style messaging. Channels (team / brand / project / department / announcements),
-- direct messages and small group DMs, threads, reactions, edits, deletes, pins, @mentions, task cards,
-- files and "remind me". Everything is read and written by the server (service role) only.
-- Run once in Supabase → SQL Editor → New query → paste → Run. Safe to run again.

create table if not exists chat_channels (
  id uuid primary key default gen_random_uuid(),
  kind text not null default 'channel' check (kind in ('channel', 'dm', 'group_dm')),
  name text not null default '',
  topic text not null default '',
  -- what the channel is about: general team talk, one brand, one project, one department (a group)
  scope text not null default 'team' check (scope in ('team', 'brand', 'project', 'department', 'announce')),
  brand_id uuid references brands (id) on delete set null,
  group_id uuid references groups (id) on delete set null,     -- department channel: the group's people are in it
  everyone boolean not null default false,                      -- every active member is in it
  is_private boolean not null default false,                    -- only invited people can see / join it
  posting text not null default 'all' check (posting in ('all', 'admins')),  -- announcements: only admins post
  dm_key text unique,                                           -- direct message: the two member ids, sorted
  created_by uuid references members (id) on delete set null,
  created_at timestamptz not null default now(),
  last_message_at timestamptz not null default now(),
  archived_at timestamptz
);

create table if not exists chat_members (
  channel_id uuid not null references chat_channels (id) on delete cascade,
  member_id uuid not null references members (id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'member')),
  last_read_at timestamptz not null default now(),
  muted boolean not null default false,
  joined_at timestamptz not null default now(),
  primary key (channel_id, member_id)
);
create index if not exists chat_members_member on chat_members (member_id);

create table if not exists chat_messages (
  id uuid primary key default gen_random_uuid(),
  channel_id uuid not null references chat_channels (id) on delete cascade,
  author_id uuid references members (id) on delete set null,
  parent_id uuid references chat_messages (id) on delete cascade,   -- a reply in a thread
  body text not null default '',
  attachments jsonb not null default '[]'::jsonb,                    -- [{ path, name, size, type }] in lead-docs
  mentions uuid[] not null default '{}',
  task_id uuid references tasks (id) on delete set null,             -- a task card
  kind text not null default 'text' check (kind in ('text', 'task', 'system')),
  reply_count int not null default 0,
  last_reply_at timestamptz,
  edited_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists chat_messages_channel on chat_messages (channel_id, created_at desc) where parent_id is null;
create index if not exists chat_messages_thread on chat_messages (parent_id, created_at) where parent_id is not null;
create index if not exists chat_messages_mentions on chat_messages using gin (mentions);

create table if not exists chat_reactions (
  message_id uuid not null references chat_messages (id) on delete cascade,
  member_id uuid not null references members (id) on delete cascade,
  emoji text not null,
  created_at timestamptz not null default now(),
  primary key (message_id, member_id, emoji)
);

create table if not exists chat_pins (
  channel_id uuid not null references chat_channels (id) on delete cascade,
  message_id uuid not null references chat_messages (id) on delete cascade,
  pinned_by uuid references members (id) on delete set null,
  pinned_at timestamptz not null default now(),
  primary key (channel_id, message_id)
);

create table if not exists chat_reminders (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references members (id) on delete cascade,
  message_id uuid not null references chat_messages (id) on delete cascade,
  remind_at timestamptz not null,
  done_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists chat_reminders_due on chat_reminders (member_id, remind_at) where done_at is null;

alter table chat_channels enable row level security;
alter table chat_members enable row level security;
alter table chat_messages enable row level security;
alter table chat_reactions enable row level security;
alter table chat_pins enable row level security;
alter table chat_reminders enable row level security;

-- Two channels to start with: #general for everyone, #announcements where only admins post
insert into chat_channels (name, topic, scope, everyone, posting)
select 'general', 'Everyone at Inloop', 'team', true, 'all'
where not exists (select 1 from chat_channels where kind = 'channel' and name = 'general');
insert into chat_channels (name, topic, scope, everyone, posting)
select 'announcements', 'Company news — only admins and CBOs post here', 'announce', true, 'admins'
where not exists (select 1 from chat_channels where kind = 'channel' and name = 'announcements');
