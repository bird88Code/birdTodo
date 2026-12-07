/**
 * AC-34 的 HTTPS 链路检查（浏览器级，不需要域名）。
 *
 * 做什么：用自签证书在本机起一个 HTTPS 反代（4443 → 应用 4000），再用无头 Chrome
 * 打开 `https://127.0.0.1:4443`，核对「真正走 https 源」时：
 *   1. 安全上下文成立（`isSecureContext`）
 *   2. manifest 能被 Chrome 解析、没有解析错误
 *   3. Chrome 的安装性检查没有报错（图标/start_url/display 齐不齐）
 *   4. Service Worker 注册成功且 scope 覆盖整站
 *   5. 断网重载仍由 SW 供壳（离线可用）
 *   6. 会话 Cookie 在 https 下可用（登录 + 读今天页）
 *
 * 明确不覆盖：手机上的「添加到主屏幕」、真机推送（需要设备与受信证书）。
 *
 * 用法：先确保应用在 4000 跑着，然后
 *   node scripts/https-check.mjs
 * 证书：data/tmp/tls/{cert,key}.pem（自签 30 天，仅本机测试用，别提交）
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const DEMO_LOGIN = {
  email: process.env.SEED_EMAIL || 'demo@example.com',
  password: process.env.SEED_PASSWORD || 'birdtodo123',
};

const APP = process.env.APP_URL || 'http://127.0.0.1:4000';
const TLS_PORT = Number(process.env.TLS_PORT || 4443);
const CDP_PORT = Number(process.env.CDP_PORT || 9226);
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const CERT = path.resolve('data', 'tmp', 'tls', 'cert.pem');
const KEY = path.resolve('data', 'tmp', 'tls', 'key.pem');

if (!fs.existsSync(CERT) || !fs.existsSync(KEY)) {
  console.error('[tls] 缺少证书，先生成：');
  console.error('  mkdir -p data/tmp/tls && openssl req -x509 -newkey rsa:2048 -nodes \\');
  console.error('    -keyout data/tmp/tls/key.pem -out data/tmp/tls/cert.pem -days 30 \\');
  console.error('    -subj "/CN=127.0.0.1" -addext "subjectAltName=IP:127.0.0.1,DNS:localhost"');
  process.exit(1);
}

const appUrl = new URL(APP);

// ---------- 1. HTTPS 反代 ----------
const proxy = https.createServer(
  { key: fs.readFileSync(KEY), cert: fs.readFileSync(CERT) },
  (req, res) => {
    const upstream = http.request(
      {
        host: appUrl.hostname,
        port: appUrl.port || 80,
        method: req.method,
        path: req.url,
        headers: { ...req.headers, host: `${appUrl.hostname}:${appUrl.port || 80}` },
      },
      (up) => {
        res.writeHead(up.statusCode || 502, up.headers);
        up.pipe(res);
      }
    );
    upstream.on('error', () => {
      if (!res.headersSent) res.writeHead(502, { 'content-type': 'text/plain' });
      res.end('upstream error');
    });
    req.pipe(upstream);
  }
);
await new Promise((resolve) => proxy.listen(TLS_PORT, '127.0.0.1', resolve));
console.log(`[tls] https://127.0.0.1:${TLS_PORT} -> ${APP}`);

// ---------- 2. 无头 Chrome ----------
const PROFILE = path.resolve('data', 'chrome-profile-tls');
const chrome = spawn(
  CHROME,
  [
    '--headless=new',
    `--remote-debugging-port=${CDP_PORT}`,
    `--user-data-dir=${PROFILE}`,
    '--no-first-run',
    '--disable-gpu',
    // 自签证书：仅本地检查用，绕开证书校验（不影响 SW 仍需 https 源这一前提）
    '--ignore-certificate-errors',
    '--window-size=1280,900',
    'about:blank',
  ],
  { stdio: 'ignore' }
);

async function waitForCdp() {
  for (let i = 0; i < 60; i += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${CDP_PORT}/json/version`);
      if (res.ok) return;
    } catch {
      /* not ready */
    }
    await delay(300);
  }
  throw new Error('Chrome 调试端口未就绪');
}

class Cdp {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.errors = [];
    this.logs = [];
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
        return;
      }
      if (msg.method === 'Log.entryAdded' && msg.params?.entry?.level === 'error') {
        this.errors.push(msg.params.entry.text);
      }
      if (msg.method === 'Runtime.consoleAPICalled' && msg.params?.type === 'error') {
        this.logs.push((msg.params.args || []).map((a) => a.value ?? a.description).join(' '));
      }
    });
  }

  send(method, params = {}) {
    this.id += 1;
    const id = this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
}

async function evaluate(cdp, expression) {
  const result = await cdp.send('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
    userGesture: true,
  });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.text);
  return result.result?.value;
}

async function main() {
  await waitForCdp();
  const target = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/new?about:blank`, { method: 'PUT' })).json();
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve);
    ws.addEventListener('error', reject);
  });
  const cdp = new Cdp(ws);
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Log.enable');
  await cdp.send('Network.enable');

  const origin = `https://127.0.0.1:${TLS_PORT}`;
  await cdp.send('Page.navigate', { url: `${origin}/today` });
  await delay(3000);

  // 首次打开是未登录状态，页面会有一条 401（预期）。单独记下来，后面看落地后的错误。
  const preLoginErrors = [...cdp.errors];

  const login = await evaluate(
    cdp,
    `fetch('/api/v1/birdtodo/auth/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include',
      body: JSON.stringify(${JSON.stringify(DEMO_LOGIN)})
    }).then((r) => r.status)`
  );

  // 登录后重载，后面的检查都在「已登录 + https + SW 控制」的状态下做
  cdp.errors.length = 0;
  await cdp.send('Page.reload', { ignoreCache: false });
  await delay(3000);

  const secureContext = await evaluate(cdp, 'window.isSecureContext');
  const swRegistrations = await evaluate(
    cdp,
    `navigator.serviceWorker.getRegistrations().then((rs) => rs.map((r) => ({
      scope: r.scope,
      active: Boolean(r.active),
      state: r.active ? r.active.state : (r.installing ? r.installing.state : 'none'),
    })))`
  );
  const manifestFetch = await evaluate(
    cdp,
    `fetch('/manifest.webmanifest').then(async (r) => ({
      status: r.status,
      contentType: r.headers.get('content-type'),
      json: await r.json().then((j) => ({
        name: j.name, short_name: j.short_name, start_url: j.start_url,
        display: j.display, icons: (j.icons || []).length,
      })).catch(() => null),
    }))`
  );

  let manifest = { url: null, errors: [], parsed: null };
  try {
    const res = await cdp.send('Page.getAppManifest');
    // CDP 的 data 是 JSON 字符串，不是对象
    const parsed = res.data ? JSON.parse(res.data) : null;
    manifest = {
      url: res.url || null,
      errors: (res.errors || []).map((e) => e.message || String(e)),
      parsed: parsed
        ? {
            name: parsed.name ?? null,
            startUrl: parsed.startUrl ?? null,
            displayMode: parsed.displayMode ?? null,
            icons: (parsed.icons || []).length,
          }
        : null,
    };
  } catch (err) {
    manifest.errors = [`getAppManifest 失败：${err.message}`];
  }

  let installability = [];
  try {
    const res = await cdp.send('Page.getInstallabilityErrors');
    installability = (res.installabilityErrors || []).map((e) => e.errorId || e.errorArguments || String(e));
  } catch (err) {
    installability = [`getInstallabilityErrors 失败：${err.message}`];
  }

  // 会话 Cookie 在 https 下可用（登录已在前面做过，这里只看读接口）
  const today = await evaluate(
    cdp,
    `fetch('/api/v1/birdtodo/today', { credentials: 'include' }).then((r) => r.json()).then((d) => ({
      ok: Boolean(d.date), overdue: Array.isArray(d.overdue) ? d.overdue.length : -1,
    })).catch(() => ({ ok: false }))`
  );

  // 断网重载：SW 应供壳
  await cdp.send('Network.emulateNetworkConditions', {
    offline: true,
    latency: 0,
    downloadThroughput: -1,
    uploadThroughput: -1,
  });
  await cdp.send('Page.reload', { ignoreCache: false });
  await delay(3000);
  const offlineShell = await evaluate(
    cdp,
    `(() => ({ hasNav: Boolean(document.querySelector('nav, aside, [data-sidebar]')), title: document.title }))()`
  );
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 0,
    downloadThroughput: -1,
    uploadThroughput: -1,
  });

  ws.close();
  console.log(
    JSON.stringify(
      {
        origin,
        secureContext,
        swRegistrations,
        manifestFetch,
        manifest,
        installability,
        login,
        today,
        offlineShell,
        preLoginErrors,
        errors: cdp.errors,
        logs: cdp.logs,
      },
      null,
      2
    )
  );
}

main()
  .catch((err) => {
    console.error('HTTPS 检查失败：', err?.message || err);
    process.exitCode = 1;
  })
  .finally(async () => {
    chrome.kill();
    proxy.close();
    await delay(300);
  });
