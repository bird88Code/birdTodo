import fs from 'node:fs';
import path from 'node:path';

/**
 * 项目根目录：从当前文件所在目录向上找带 package.json 的目录。
 * 开发（tsx 跑 server/src）与生产（node 跑 dist/server/src）层级不同，
 * 写死 `__dirname/../..` 会在构建产物里落到 dist/，导致 .env 与 data 目录错位。
 */
export function findRootDir(start = __dirname): string {
  let dir = start;
  for (let i = 0; i < 8; i += 1) {
    if (fs.existsSync(path.join(dir, 'package.json'))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return path.resolve(start, '..', '..');
}

export const ROOT_DIR = findRootDir();
