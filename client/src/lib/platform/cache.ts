/**
 * 已访问数据的本地缓存（按「API 环境 + 账号 + 请求」隔离）。
 *
 * 只缓存 GET 的成功结果，安装版离线启动时用它渲染最近一次在线确认的内容；
 * 待同步操作仍走 offline.ts 的队列，两者互不覆盖。
 */

const DB_NAME = 'birdtodo-cache';
const DB_VERSION = 1;
const STORE = 'responses';

let scope = '';

/** apiBase|accountId —— 账号切换或环境切换都必须重置作用域。 */
export function setCacheScope(next: string) {
  scope = next;
}

export function currentScope() {
  return scope;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function keyOf(url: string) {
  return `${scope}|${url}`;
}

export async function cacheRead<T>(url: string): Promise<T | undefined> {
  if (typeof indexedDB === 'undefined' || !scope) return undefined;
  try {
    const db = await openDb();
    return await new Promise<T | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readonly');
      const req = tx.objectStore(STORE).get(keyOf(url));
      req.onsuccess = () => {
        const row = req.result as { body?: string } | undefined;
        if (!row?.body) return resolve(undefined);
        try {
          resolve(JSON.parse(row.body) as T);
        } catch {
          resolve(undefined);
        }
      };
      req.onerror = () => reject(req.error);
      tx.oncomplete = () => db.close();
    });
  } catch {
    return undefined;
  }
}

export async function cacheWrite(url: string, data: unknown): Promise<void> {
  if (typeof indexedDB === 'undefined' || !scope) return;
  try {
    const db = await openDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put({
        key: keyOf(url),
        scope,
        body: JSON.stringify(data ?? null),
        savedAt: new Date().toISOString(),
      });
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => resolve();
    });
  } catch {
    /* 缓存写失败不影响主流程 */
  }
}

/** 退出登录、切换账号时清掉旧账号在本地留下的内容。 */
export async function clearCacheScope(): Promise<void> {
  if (typeof indexedDB === 'undefined' || !scope) return;
  try {
    const db = await openDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE, 'readwrite');
      const store = tx.objectStore(STORE);
      const req = store.openCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) return;
        if ((cursor.value as { scope?: string }).scope === scope) cursor.delete();
        cursor.continue();
      };
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => resolve();
    });
  } catch {
    /* 忽略 */
  }
}
