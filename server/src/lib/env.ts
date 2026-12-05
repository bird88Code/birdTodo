import fs from 'node:fs';
import path from 'node:path';
import { findRootDir } from './paths';

/**
 * 轻量 .env 读取（不引入额外依赖）。已存在的环境变量优先，方便容器与 CI 覆盖。
 * 支持 KEY=VALUE、引号、行内 # 注释与空行。
 */
function loadEnvFile(file: string) {
  if (!fs.existsSync(file)) return;
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    } else {
      const hash = value.indexOf(' #');
      if (hash > 0) value = value.slice(0, hash).trim();
    }
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

const root = findRootDir(__dirname);
loadEnvFile(path.join(root, '.env'));
loadEnvFile(path.join(root, `.env.${process.env.NODE_ENV || 'development'}`));

export const envLoadedFrom = root;
