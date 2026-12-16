-- Email leads from the CRM, sent from each person's own Gmail ("Connect Gmail" adds the gmail.send permission).
-- Sent emails are kept on the lead's history (lead_events type 'email_sent').
alter table members add column if not exists gmail_connected_at timestamptz;
alter table members add column if not exists gmail_address text;
