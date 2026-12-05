-- 日历事件恢复（备份导入）与其他实体对齐：新 uid + legacy_id 追溯源记录。
-- calendar_events.uid 是全局唯一（跨账号），不能复用源账号 uid，否则唯一约束/去重会吞掉恢复。
ALTER TABLE calendar_events ADD COLUMN IF NOT EXISTS legacy_id text;
CREATE UNIQUE INDEX IF NOT EXISTS calendar_events_legacy_idx
  ON calendar_events (user_id, legacy_id) WHERE legacy_id IS NOT NULL;
