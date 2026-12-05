import path from 'node:path';

// 必须在导入任何读取 process.env 的模块（config / embedded-pg）之前执行，
// 因此单独成模块并作为 global-setup 的第一个 import。
process.env.NODE_ENV = 'test';
process.env.DB_HOST = '127.0.0.1';
process.env.DB_PORT = '55433';
process.env.DB_NAME = 'workbench_test';
process.env.DB_USER = 'workbench';
process.env.DB_PASSWORD = 'workbench';
process.env.PG_PORT = '55433';
process.env.PG_DATA_DIR = path.resolve(__dirname, '..', '..', 'data', 'pg-test');
process.env.DATA_DIR = path.resolve(__dirname, '..', '..', 'data', 'test');
process.env.SCHEDULER_ENABLED = 'false';
process.env.SESSION_SECRET = process.env.SESSION_SECRET || 'test-session-secret-value-0123456789';

export const TEST_PG_PORT = 55433;
export const TEST_DB = 'workbench_test';
