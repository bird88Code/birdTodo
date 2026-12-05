import path from 'node:path';

// 必须在导入任何读取 process.env 的模块（config / embedded-pg）之前执行，
// 因此单独成模块并作为 global-setup 的第一个 import。
//
// TEST_EXTERNAL_PG=1：测试连接外部 PostgreSQL（CI 的 service 容器），
// 连接参数全部允许环境变量覆盖；此时不启动 embedded 实例，也不设置它的端口/数据目录。
const EXTERNAL_PG = process.env.TEST_EXTERNAL_PG === '1';

process.env.NODE_ENV = 'test';
process.env.DB_HOST = process.env.DB_HOST || '127.0.0.1';
process.env.DB_PORT = EXTERNAL_PG ? process.env.DB_PORT || '5432' : '55433';
process.env.DB_NAME = EXTERNAL_PG ? process.env.DB_NAME || 'workbench_test' : 'workbench_test';
process.env.DB_USER = EXTERNAL_PG ? process.env.DB_USER || 'postgres' : 'workbench';
process.env.DB_PASSWORD = EXTERNAL_PG ? process.env.DB_PASSWORD || 'postgres' : 'workbench';
if (!EXTERNAL_PG) {
  process.env.PG_PORT = '55433';
  process.env.PG_DATA_DIR = path.resolve(__dirname, '..', '..', 'data', 'pg-test');
  process.env.DATA_DIR = path.resolve(__dirname, '..', '..', 'data', 'test');
}
process.env.SCHEDULER_ENABLED = 'false';
process.env.SESSION_SECRET = process.env.SESSION_SECRET || 'test-session-secret-value-0123456789';

export const TEST_EXTERNAL_PG = EXTERNAL_PG;
export const TEST_PG_PORT = Number(process.env.DB_PORT);
export const TEST_DB = process.env.DB_NAME as string;
