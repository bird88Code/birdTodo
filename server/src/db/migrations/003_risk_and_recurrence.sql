-- 003_risk_and_recurrence.sql
-- 增量迁移：项目「风险与待确认事项」备注 + 重复任务「结束次数」。
-- 全部为可空追加列，旧接口不受影响。

-- 项目概览的风险或待确认事项（规格 §4.4：项目概览要有风险或待确认事项）
ALTER TABLE projects ADD COLUMN IF NOT EXISTS risk_note text;

-- 重复任务按次数结束：累计完成 N 个实例后不再推进下一次，父任务直接置完成
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS recurrence_end_count integer;
