import './lib/env';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { ROOT_DIR } from './lib/paths';

function bool(value: string | undefined, fallback: boolean) {
  if (value === undefined) return fallback;
  return ['1', 'true', 'yes', 'on'].includes(value.toLowerCase());
}

// 开发与构建产物的目录层级不同，统一由 paths 定位项目根
const rootDir = ROOT_DIR;
const dataDir = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.join(rootDir, 'data');

function ensureDir(dir: string) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/**
 * 会话密钥：生产环境必须由环境变量提供；开发环境缺失时生成本地密钥文件，
 * 保证重启后会话仍然有效，同时不把默认密钥写进代码。
 */
function resolveSessionSecret(): string {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16) {
    return process.env.SESSION_SECRET;
  }
  ensureDir(dataDir);
  const secretFile = path.join(dataDir, '.session-secret');
  if (fs.existsSync(secretFile)) {
    return fs.readFileSync(secretFile, 'utf8').trim();
  }
  const secret = crypto.randomBytes(48).toString('hex');
  fs.writeFileSync(secretFile, secret, { mode: 0o600 });
  return secret;
}

export const config = {
  env: process.env.NODE_ENV || 'development',
  isProd: process.env.NODE_ENV === 'production',
  port: Number(process.env.PORT || 4000),
  rootDir,
  dataDir: ensureDir(dataDir),
  uploadsDir: ensureDir(path.join(dataDir, 'uploads')),
  exportsDir: ensureDir(path.join(dataDir, 'exports')),
  backupsDir: ensureDir(path.join(dataDir, 'backups')),
  clientDist: path.join(rootDir, 'dist', 'web'),
  sessionSecret: resolveSessionSecret(),
  sessionCookie: process.env.SESSION_COOKIE || 'wb_session',
  // HTTP 临时访问时必须设为 false，否则浏览器不会在非 HTTPS 页面保存会话 cookie
  sessionCookieSecure: bool(process.env.SESSION_COOKIE_SECURE, process.env.NODE_ENV === 'production'),
  sessionTtlDays: Number(process.env.SESSION_TTL_DAYS || 30),
  // 与上游 Tududi 一致使用 PostgreSQL；测试与本地开发通过 embedded-postgres 提供实例。
  db: {
    dialect: (process.env.DB_DIALECT || 'postgres') as 'postgres',
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 5432),
    database: process.env.DB_NAME || 'birdtodo',
    username: process.env.DB_USER || 'birdtodo',
    password: process.env.DB_PASSWORD || 'birdtodo',
    logging: bool(process.env.DB_LOGGING, false),
  },
  push: {
    publicKey: process.env.VAPID_PUBLIC_KEY || '',
    privateKey: process.env.VAPID_PRIVATE_KEY || '',
    subject: process.env.VAPID_SUBJECT || 'mailto:birdtodo@localhost',
  },
  scheduler: {
    // 服务端提醒扫描间隔；分钟级窗口验收要求不超过 60 秒。
    reminderTickMs: Number(process.env.REMINDER_TICK_MS || 30000),
    feedRefreshMs: Number(process.env.FEED_REFRESH_MS || 15 * 60 * 1000),
    enabled: bool(process.env.SCHEDULER_ENABLED, true),
  },
  cors: {
    origins: (process.env.CORS_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean),
  },
  limits: {
    uploadBytes: Number(process.env.UPLOAD_MAX_BYTES || 10 * 1024 * 1024),
    pageSize: Number(process.env.PAGE_SIZE || 50),
  },
};

export type AppConfig = typeof config;
