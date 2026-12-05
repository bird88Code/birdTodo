import path from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['server/tests/**/*.test.ts', 'client/tests/**/*.test.tsx', 'client/tests/**/*.test.ts'],
    globalSetup: ['./server/tests/global-setup.ts'],
    env: {
      NODE_ENV: 'test',
      DB_HOST: '127.0.0.1',
      DB_PORT: '55433',
      DB_NAME: 'workbench_test',
      DB_USER: 'workbench',
      DB_PASSWORD: 'workbench',
      DATA_DIR: path.resolve(__dirname, 'data', 'test'),
      SCHEDULER_ENABLED: 'false',
      SESSION_SECRET: 'test-session-secret-value-0123456789',
    },
    fileParallelism: false,
    // 单机嵌入式 PostgreSQL 在 Windows 上每次提交都要落盘（实测单例 12–19s，
    // `resetDatabase` 清 20 张表在磁盘忙时能超过 60s）。超时值按实际速度给足，
    // 否则会把「慢」误报成「挂」。
    testTimeout: 60000,
    hookTimeout: 180000,
    // 同理：默认 10s 的收尾超时在本机不够。测试结束后 vitest 要关 vite server
    // （要遍历 ./data 下几十万文件的目录树），实测超过 10s，于是日志末尾会打
    // `close timed out after 10000ms` + `something prevents Vite server from exiting`。
    // 这两句是超时提示，不是句柄泄漏：给到 60s 后实测 0 次。
    teardownTimeout: 60000,
  },
});
