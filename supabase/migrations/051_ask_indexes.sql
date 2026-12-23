-- "Waiting for your update" on the Overview looks up questions by who was asked and by who asked, on every load.
-- Without these it read the whole task history each time.
create index if not exists task_events_ask_to on task_events ((data->>'to'), created_at desc) where type = 'ask';
create index if not exists task_events_ask_by on task_events (actor_id, created_at desc) where type = 'ask';
