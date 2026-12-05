/**
 * 命令行脚本的统一入口：`PG_EMBEDDED=1` 时，库没起来就先把嵌入式 PostgreSQL 拉起。
 *
 * 背景：README 的快速开始是 `db:migrate` → `db:seed` → `dev`，但只有 `npm start`
 * 和 `npm run db:up` 会启动实例。新机器上照 README 走会在 migrate 阶段报
 * ECONNREFUSED。这里补上这一步：**先试着连一次**，连得上就什么都不做
 * （否则会和已在运行的 `db:up` 抢同一个数据目录和端口）。
 *
 * 生产与容器环境 `PG_EMBEDDED=0`（或未设置），本函数直接返回，不产生副作用。
 */
import { sequelize } from '../../server/src/db/models';
import { startEmbeddedPostgres } from '../../server/src/db/embedded';

export async function ensureDatabase() {
  if (process.env.PG_EMBEDDED !== '1') return false;

  try {
    await sequelize.authenticate();
    return false;
  } catch {
    // 连不上：数据库没起或还没建库，继续往下走
  }

  await startEmbeddedPostgres(process.env.DB_NAME || 'workbench');
  return true;
}
