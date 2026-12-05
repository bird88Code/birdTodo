-- 001_init.sql
-- 初始结构。字段命名与上游 Tududi v2.1.6 对齐（task.status 整数、start_has_time /
-- due_has_time、start_date / due_date / defer_until / reminder_at、recurrence_*、
-- recurring_completions 语义），新增字段一律追加，不改动既有语义。

CREATE TABLE users (
  id                    serial PRIMARY KEY,
  email                 text NOT NULL,
  name                  text NOT NULL,
  password_hash         text NOT NULL,
  timezone              text NOT NULL DEFAULT 'Asia/Shanghai',
  week_start            integer NOT NULL DEFAULT 1,
  locale                text NOT NULL DEFAULT 'zh-CN',
  ai_token_hash         text,
  ai_token_created_at   timestamptz,
  ai_token_last_used_at timestamptz,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX users_email_lower_idx ON users (lower(email));

CREATE TABLE areas (
  id         serial PRIMARY KEY,
  user_id    integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name       text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX areas_user_idx ON areas (user_id);

CREATE TABLE projects (
  id             serial PRIMARY KEY,
  uid            text NOT NULL UNIQUE,
  user_id        integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  area_id        integer REFERENCES areas(id) ON DELETE SET NULL,
  name           text NOT NULL,
  description    text,
  status         text NOT NULL DEFAULT 'not_started',
  -- 上游 is_maintenance：长期维护事项。false = 有明确交付的项目。
  is_maintenance boolean NOT NULL DEFAULT false,
  next_step_text text,
  next_task_uid  text,
  wip_limit      integer,
  pin_to_sidebar boolean NOT NULL DEFAULT false,
  pin_order      integer NOT NULL DEFAULT 0,
  color          text,
  start_date_at  timestamptz,
  due_date_at    timestamptz,
  last_review_at timestamptz,
  archived_at    timestamptz,
  revision       integer NOT NULL DEFAULT 1,
  deleted_at     timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX projects_user_status_idx ON projects (user_id, status);
CREATE INDEX projects_user_pin_idx ON projects (user_id, pin_to_sidebar, pin_order);
CREATE INDEX projects_user_updated_idx ON projects (user_id, updated_at DESC);

CREATE TABLE tasks (
  id                 serial PRIMARY KEY,
  uid                text NOT NULL UNIQUE,
  user_id            integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  project_id         integer REFERENCES projects(id) ON DELETE SET NULL,
  parent_uid         text,
  is_checklist_item  boolean NOT NULL DEFAULT false,
  name               text NOT NULL,
  note               text,
  -- 0 not_started / 1 in_progress / 2 done / 3 archived / 4 waiting /
  -- 5 cancelled / 6 planned（上游编码）；7 in_review（本项目新增：待验收）
  status             integer NOT NULL DEFAULT 0,
  priority           integer NOT NULL DEFAULT 0,
  tags               jsonb NOT NULL DEFAULT '[]'::jsonb,
  start_date         timestamptz,
  start_has_time     boolean NOT NULL DEFAULT false,
  due_date           timestamptz,
  due_has_time       boolean NOT NULL DEFAULT false,
  defer_until        timestamptz,
  reminder_at        timestamptz,
  reminder_offset    text,
  reminder_sent_at   timestamptz,
  estimated_minutes  integer,
  recurrence_type    text NOT NULL DEFAULT 'none',
  recurrence_interval integer,
  recurrence_end_date timestamptz,
  recurrence_weekday  integer,
  recurrence_weekdays text,
  recurrence_month_day integer,
  recurrence_week_of_month integer,
  completion_based   boolean NOT NULL DEFAULT false,
  series_uid         text,
  series_timezone    text,
  delivery_at        timestamptz,
  completed_at       timestamptz,
  cancelled_at       timestamptz,
  archived_at        timestamptz,
  deleted_at         timestamptz,
  source_inbox_uid   text,
  sort_order         integer NOT NULL DEFAULT 0,
  revision           integer NOT NULL DEFAULT 1,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX tasks_user_status_idx ON tasks (user_id, status);
CREATE INDEX tasks_user_project_idx ON tasks (user_id, project_id, status);
CREATE INDEX tasks_user_due_idx ON tasks (user_id, due_date);
CREATE INDEX tasks_user_start_idx ON tasks (user_id, start_date);
CREATE INDEX tasks_parent_idx ON tasks (parent_uid);
CREATE INDEX tasks_series_idx ON tasks (series_uid);

-- 重复任务的实例记录（对应上游 recurring_completions，补充例外与计划日）
CREATE TABLE task_occurrences (
  id             serial PRIMARY KEY,
  user_id        integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  task_uid       text NOT NULL,
  occurrence_key text NOT NULL,
  planned_for    timestamptz,
  completed_at   timestamptz,
  skipped_at     timestamptz,
  exception      jsonb,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX task_occurrences_unique_idx ON task_occurrences (task_uid, occurrence_key);
CREATE INDEX task_occurrences_user_idx ON task_occurrences (user_id, planned_for);

CREATE TABLE inbox_items (
  id              serial PRIMARY KEY,
  uid             text NOT NULL UNIQUE,
  user_id         integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title           text,
  content         text,
  link            text,
  attachments     jsonb NOT NULL DEFAULT '[]'::jsonb,
  tags            jsonb NOT NULL DEFAULT '[]'::jsonb,
  -- inbox / archived / converted
  status          text NOT NULL DEFAULT 'inbox',
  pinned          boolean NOT NULL DEFAULT false,
  converted_type  text,
  converted_uid   text,
  sort_order      integer NOT NULL DEFAULT 0,
  revision        integer NOT NULL DEFAULT 1,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX inbox_user_status_idx ON inbox_items (user_id, status, created_at DESC);
CREATE INDEX inbox_user_updated_idx ON inbox_items (user_id, updated_at DESC);

-- 转换来源关联：灵感 → 项目 / 任务 / 资料
CREATE TABLE origin_links (
  id          serial PRIMARY KEY,
  user_id     integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  source_type text NOT NULL,
  source_uid  text NOT NULL,
  target_type text NOT NULL,
  target_uid  text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX origin_links_unique_idx ON origin_links (source_type, source_uid, target_type, target_uid);
CREATE INDEX origin_links_target_idx ON origin_links (target_type, target_uid);

CREATE TABLE notes (
  id               serial PRIMARY KEY,
  uid              text NOT NULL UNIQUE,
  user_id          integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  project_id       integer REFERENCES projects(id) ON DELETE CASCADE,
  title            text NOT NULL,
  body_md          text NOT NULL DEFAULT '',
  -- overview / spec / workflow / review / note
  note_type        text NOT NULL DEFAULT 'note',
  group_name       text,
  group_order      integer NOT NULL DEFAULT 0,
  current_revision integer NOT NULL DEFAULT 1,
  source_refs      jsonb NOT NULL DEFAULT '[]'::jsonb,
  template_key     text,
  revision         integer NOT NULL DEFAULT 1,
  deleted_at       timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX notes_project_idx ON notes (project_id, note_type);
CREATE INDEX notes_user_updated_idx ON notes (user_id, updated_at DESC);

CREATE TABLE note_revisions (
  id          serial PRIMARY KEY,
  note_uid    text NOT NULL REFERENCES notes(uid) ON DELETE CASCADE,
  user_id     integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  revision    integer NOT NULL,
  title       text NOT NULL,
  body_md     text NOT NULL,
  -- manual / ai_draft / restore / import
  source      text NOT NULL DEFAULT 'manual',
  draft_uid   text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX note_revisions_unique_idx ON note_revisions (note_uid, revision);

CREATE TABLE resources (
  id           serial PRIMARY KEY,
  uid          text NOT NULL UNIQUE,
  user_id      integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  owner_type   text NOT NULL,
  owner_uid    text NOT NULL,
  kind         text NOT NULL,
  url          text,
  filename     text,
  stored_name  text,
  size         integer,
  mime         text,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX resources_owner_idx ON resources (owner_type, owner_uid);

CREATE TABLE calendar_events (
  id           serial PRIMARY KEY,
  uid          text NOT NULL UNIQUE,
  user_id      integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  project_id   integer REFERENCES projects(id) ON DELETE SET NULL,
  title        text NOT NULL,
  description  text,
  location     text,
  start_at     timestamptz NOT NULL,
  end_at       timestamptz,
  all_day      boolean NOT NULL DEFAULT false,
  timezone     text,
  -- local / ics
  source       text NOT NULL DEFAULT 'local',
  feed_id      integer,
  external_uid text,
  recurrence_type      text NOT NULL DEFAULT 'none',
  recurrence_interval  integer,
  recurrence_end_date  timestamptz,
  recurrence_weekdays  text,
  recurrence_month_day integer,
  series_uid   text,
  reminder_at  timestamptz,
  reminder_offset text,
  revision     integer NOT NULL DEFAULT 1,
  deleted_at   timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX calendar_events_user_range_idx ON calendar_events (user_id, start_at);
CREATE INDEX calendar_events_project_idx ON calendar_events (project_id, start_at);

CREATE TABLE calendar_events_exceptions (
  id            serial PRIMARY KEY,
  user_id       integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  series_uid    text NOT NULL,
  occurrence_key text NOT NULL,
  action        text NOT NULL,
  payload       jsonb,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX calendar_exceptions_unique_idx ON calendar_events_exceptions (series_uid, occurrence_key);

CREATE TABLE calendar_feeds (
  id              serial PRIMARY KEY,
  uid             text NOT NULL UNIQUE,
  user_id         integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name            text NOT NULL,
  url             text NOT NULL,
  color           text NOT NULL DEFAULT '#6366f1',
  enabled         boolean NOT NULL DEFAULT true,
  last_status     text,
  last_error      text,
  last_fetched_at timestamptz,
  cached_events   jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX calendar_feeds_user_idx ON calendar_feeds (user_id);

CREATE TABLE push_subscriptions (
  id           serial PRIMARY KEY,
  uid          text NOT NULL UNIQUE,
  user_id      integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device_label text,
  endpoint     text NOT NULL,
  keys         jsonb NOT NULL DEFAULT '{}'::jsonb,
  user_agent   text,
  last_seen_at timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX push_subscriptions_endpoint_idx ON push_subscriptions (user_id, endpoint);

CREATE TABLE reminder_deliveries (
  id             serial PRIMARY KEY,
  user_id        integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  subject_type   text NOT NULL,
  subject_uid    text NOT NULL,
  occurrence_key text NOT NULL DEFAULT 'single',
  fire_at        timestamptz NOT NULL,
  title          text NOT NULL,
  body           text,
  -- pending / sent / failed / cancelled
  state          text NOT NULL DEFAULT 'pending',
  attempts       integer NOT NULL DEFAULT 0,
  last_error     text,
  sent_at        timestamptz,
  subscription_uid text,
  business_key   text NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX reminder_deliveries_business_idx ON reminder_deliveries (business_key);
CREATE INDEX reminder_deliveries_due_idx ON reminder_deliveries (state, fire_at);

CREATE TABLE ai_drafts (
  id            serial PRIMARY KEY,
  uid           text NOT NULL UNIQUE,
  user_id       integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  project_id    integer REFERENCES projects(id) ON DELETE SET NULL,
  project_uid   text,
  kind          text NOT NULL,
  title         text,
  status        text NOT NULL DEFAULT 'received',
  base_revision integer,
  schema_version integer NOT NULL DEFAULT 1,
  source_refs   jsonb NOT NULL DEFAULT '[]'::jsonb,
  proposals     jsonb NOT NULL DEFAULT '[]'::jsonb,
  payload_hash  text NOT NULL,
  selected_keys jsonb,
  applied_result jsonb,
  applied_at    timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX ai_drafts_dedupe_idx ON ai_drafts (user_id, project_uid, kind, payload_hash);
CREATE INDEX ai_drafts_user_idx ON ai_drafts (user_id, created_at DESC);

CREATE TABLE change_log (
  seq         bigserial PRIMARY KEY,
  user_id     integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  entity_type text NOT NULL,
  entity_uid  text NOT NULL,
  op          text NOT NULL,
  revision    integer,
  payload     jsonb,
  actor       text NOT NULL DEFAULT 'user',
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX change_log_user_seq_idx ON change_log (user_id, seq);

CREATE TABLE mutation_receipts (
  id           serial PRIMARY KEY,
  user_id      integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  mutation_id  text NOT NULL,
  request_hash text NOT NULL,
  response     jsonb NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX mutation_receipts_unique_idx ON mutation_receipts (user_id, mutation_id);

CREATE TABLE import_jobs (
  id          serial PRIMARY KEY,
  uid         text NOT NULL UNIQUE,
  user_id     integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind        text NOT NULL,
  status      text NOT NULL DEFAULT 'previewed',
  target_project_uid text,
  payload     jsonb NOT NULL,
  preview     jsonb,
  report      jsonb,
  applied_at  timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX import_jobs_user_idx ON import_jobs (user_id, created_at DESC);

CREATE TABLE export_jobs (
  id           serial PRIMARY KEY,
  uid          text NOT NULL UNIQUE,
  user_id      integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind         text NOT NULL,
  params       jsonb NOT NULL DEFAULT '{}'::jsonb,
  status       text NOT NULL DEFAULT 'pending',
  file_path    text,
  filename     text,
  error        text,
  completed_at timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX export_jobs_user_idx ON export_jobs (user_id, created_at DESC);
