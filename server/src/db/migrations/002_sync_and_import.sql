-- 002_sync_and_import.sql
-- 增量迁移：为导入去重、通知偏好、复盘节奏与同步查询补充字段与索引。
-- 全部为可空或带默认值的追加变更，旧接口不受影响。

ALTER TABLE users ADD COLUMN IF NOT EXISTS notification_prefs jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE projects ADD COLUMN IF NOT EXISTS review_cadence_days integer;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS next_review_at timestamptz;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS template_key text;

-- 上游迁移：保留原始主键，便于重复导入时识别已存在记录
ALTER TABLE projects ADD COLUMN IF NOT EXISTS legacy_id text;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS legacy_id text;
ALTER TABLE inbox_items ADD COLUMN IF NOT EXISTS legacy_id text;
ALTER TABLE notes ADD COLUMN IF NOT EXISTS legacy_id text;
CREATE UNIQUE INDEX IF NOT EXISTS projects_legacy_idx ON projects (user_id, legacy_id) WHERE legacy_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS tasks_legacy_idx ON tasks (user_id, legacy_id) WHERE legacy_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS inbox_legacy_idx ON inbox_items (user_id, legacy_id) WHERE legacy_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS notes_legacy_idx ON notes (user_id, legacy_id) WHERE legacy_id IS NOT NULL;

-- 重复系列的锚点：首次实例的计划日，用于对齐「每 N 天/周/月」的间隔
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS series_anchor date;

-- 提醒按主体撤销与重排
CREATE INDEX IF NOT EXISTS reminder_deliveries_subject_idx ON reminder_deliveries (subject_type, subject_uid, state);

-- 变更游标分页
CREATE INDEX IF NOT EXISTS change_log_user_created_idx ON change_log (user_id, created_at);

-- 灵感转换幂等：同一灵感同一目标类型只产生一个关联
CREATE INDEX IF NOT EXISTS origin_links_source_idx ON origin_links (user_id, source_uid);

-- 全量导出与回收站查询
CREATE INDEX IF NOT EXISTS tasks_deleted_idx ON tasks (user_id, deleted_at);
CREATE INDEX IF NOT EXISTS notes_deleted_idx ON notes (user_id, deleted_at);
CREATE INDEX IF NOT EXISTS tasks_inbox_source_idx ON tasks (source_inbox_uid);
