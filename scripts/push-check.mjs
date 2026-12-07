#!/usr/bin/env node
/**
 * AC-20 客户端半边验证：Service Worker 收到 push → 弹通知 → 通知里带深链 data。
 *
 * ## 为什么需要它
 *
 * AC-20 的服务端半边（改期后旧时刻的待投递计划被撤销）已经由 `tasks.test.ts` 自动化。
 * 剩下「真机锁屏收到通知并点开目标」确实要设备，但中间还有一环**不需要设备**：
 * 浏览器里 SW 的 `push` 事件处理是否真的弹出了通知、通知的 `data.url` 是否指向正确深链、
 * 同一 `deliveryUid` 重复投递会不会堆通知。这一环用 CDP 直接给 SW 派发真实 `push` 事件就能验。
 *
 * ## 它验不了什么（必须写清楚，别当验收）
 *
 *   - 不经过 Web Push 服务：没有 VAPID 就没有真实下发，这里是**直接给 SW 派事件**；
 *   - 不验 `notificationclick`：CDP 只能派 `push`，派不出带 `notification` 字段的
 *     NotificationEvent，所以「点击后跳到深链」仍属真机项；
 *   - 不验锁屏/iOS 主屏行为。
 *
 * ## 用法
 *
 * 先让应用在 4000 跑着（`npm run db:up` + `npm start`），然后：
 *   node scripts/push-check.mjs
 *
 * 产物：`artifacts/push-check.log`（本脚本把结论打到 stdout，重定向即可）。
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const APP = process.env.APP_URL || 'http://127.0.0.1:4000';
const CDP_PORT = Number(process.env.CDP_PORT || 9227);
const CHROME =
  process.env.CHROME ||
  'C:/Program Files/Google/Chrome/Application/chrome.exe';
const ORIGIN = new URL(APP).origin;
const DEMO_LOGIN = {
  email: process.env.SEED_EMAIL || 'demo@example.com',
  password: process.env.SEED_PASSWORD || 'birdtodo123',
};

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

if (!fs.existsSync(CHROME)) {
  console.error(`[push-check] 找不到 Chrome：${CHROME}（用 CHROME 环境变量指定）`);
  process.exit(2);
}

// ---------- 1. 无头 Chrome ----------
const PROFILE = path.resolve('data', 'chrome-profile-push');
const chrome = spawn(
  CHROME,
  [
    '--headless=new',
    `--remote-debugging-port=${CDP_PORT}`,
    `--user-data-dir=${PROFILE}`,
    '--no-first-run',
    '--disable-gpu',
    '--window-size=1280,900',
    'about:blank',
  ],
  { stdio: 'ignore' }
);

async function waitForCdp() {
  for (let i = 0; i < 60; i += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${CDP_PORT}/json/version`);
      if (res.ok) return res;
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
    this.events = [];
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
        return;
      }
      if (msg.method) this.events.push(msg);
      if (msg.method === 'Log.entryAdded' && msg.params?.entry?.level === 'error') {
        this.errors.push(msg.params.entry.text);
      }
      if (msg.method === 'Runtime.consoleAPICalled' && msg.params?.type === 'error') {
        this.errors.push((msg.params.args || []).map((a) => a.value ?? a.description).join(' '));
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

  /** 等某个事件出现（已收到的不算，只看调用之后新来的）。 */
  waitForEvent(method, predicate = () => true, timeoutMs = 15000) {
    const start = this.events.length;
    const deadline = Date.now() + timeoutMs;
    return new Promise((resolve, reject) => {
      const tick = () => {
        for (let i = start; i < this.events.length; i += 1) {
          const ev = this.events[i];
          if (ev.method === method && predicate(ev.params)) return resolve(ev.params);
        }
        if (Date.now() > deadline) return reject(new Error(`等待 ${method} 超时`));
        setTimeout(tick, 200);
      };
      tick();
    });
  }
}

async function connect(wsUrl) {
  const ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve);
    ws.addEventListener('error', reject);
  });
  return new Cdp(ws);
}

async function evaluate(cdp, expression) {
  const result = await cdp.send('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
    userGesture: true,
  });
  if (result.exceptionDetails) {
    throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
  }
  return result.result?.value;
}

const readNotifications = `navigator.serviceWorker.ready
  .then((reg) => reg.getNotifications())
  .then((list) => list.map((n) => ({ title: n.title, body: n.body, tag: n.tag, data: n.data })))`;

const closeNotifications = `navigator.serviceWorker.ready
  .then((reg) => reg.getNotifications())
  .then((list) => list.forEach((n) => n.close()))
  .then(() => true)`;

async function main() {
  const version = await (await waitForCdp()).json();

  // 通知权限是浏览器级的，命令要发到 browser target 的会话上
  const browser = await connect(version.webSocketDebuggerUrl);
  await browser.send('Browser.grantPermissions', {
    origin: ORIGIN,
    permissions: ['notifications'],
  });
  console.log(`[push-check] 已授予 ${ORIGIN} 通知权限`);

  const target = await (
    await fetch(`http://127.0.0.1:${CDP_PORT}/json/new?about:blank`, { method: 'PUT' })
  ).json();
  const cdp = await connect(target.webSocketDebuggerUrl);
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Log.enable');
  await cdp.send('ServiceWorker.enable');

  // ---------- 2. 登录并让 SW 控制页面 ----------
  await cdp.send('Page.navigate', { url: `${ORIGIN}/today` });
  await delay(3000);
  const preLoginErrors = [...cdp.errors];
  const login = await evaluate(
    cdp,
    `fetch('/api/v1/birdtodo/auth/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include',
      body: JSON.stringify(${JSON.stringify(DEMO_LOGIN)})
    }).then((r) => r.status)`
  );
  cdp.errors.length = 0;
  await cdp.send('Page.reload', { ignoreCache: false });
  await delay(3000);

  const sw = await evaluate(
    cdp,
    `navigator.serviceWorker.getRegistrations().then((list) => list.map((r) => ({
      scope: r.scope, state: r.active && r.active.state
    })))`
  );
  const secure = await evaluate(cdp, 'window.isSecureContext');
  const permission = await evaluate(cdp, 'Notification.permission');
  console.log(`[push-check] login=${login} secureContext=${secure} permission=${permission}`);
  console.log(`[push-check] SW 注册：${JSON.stringify(sw)}`);

  if (!sw.length || sw[0].state !== 'activated') {
    throw new Error('Service Worker 未激活，后续检查无意义');
  }

  // ---------- 3. 拿到 registrationId ----------
  const updated = await cdp.waitForEvent(
    'ServiceWorker.workerRegistrationUpdated',
    (params) => (params.registrations || []).some((r) => (r.scopeURL || '').startsWith(ORIGIN)),
    15000
  );
  const registration = (updated.registrations || []).find((r) =>
    (r.scopeURL || '').startsWith(ORIGIN)
  );
  const registrationId = registration.registrationId;
  console.log(`[push-check] registrationId=${registrationId} scope=${registration.scopeURL}`);

  // ---------- 4. 派发真实 push 事件 ----------
  async function dispatch(payload) {
    await cdp.send('ServiceWorker.dispatchEvent', {
      origin: ORIGIN,
      registrationId,
      type: 'push',
      data: JSON.stringify(payload),
    });
    await delay(800);
    return evaluate(cdp, readNotifications);
  }

  await evaluate(cdp, closeNotifications);

  const taskPayload = {
    title: '玄鸟待办提醒',
    body: '「改期检查」到点了',
    subjectType: 'task',
    subjectUid: 'tsk_pushcheck',
    deliveryUid: 'dlv_pushcheck_1',
  };
  const afterTask = await dispatch(taskPayload);
  console.log(`[push-check] 任务类 push 后通知：${JSON.stringify(afterTask)}`);

  const eventPayload = {
    title: '日程提醒',
    body: '「周会对账」15 分钟后开始',
    subjectType: 'event',
    subjectUid: 'evt_pushcheck',
    deliveryUid: 'dlv_pushcheck_2',
  };
  const afterEvent = await dispatch(eventPayload);
  console.log(`[push-check] 日程类 push 后通知：${JSON.stringify(afterEvent)}`);

  // 同一 deliveryUid 再投一次：SW 用 tag=wb-<deliveryUid> 覆盖，应该仍然只有一条
  const afterRepeat = await dispatch(taskPayload);
  console.log(`[push-check] 同 deliveryUid 重投后通知：${JSON.stringify(afterRepeat)}`);

  // ---------- 5. 断言 ----------
  const taskNote = afterTask.find((n) => n.tag === 'wb-dlv_pushcheck_1');
  const eventNote = afterEvent.find((n) => n.tag === 'wb-dlv_pushcheck_2');
  const repeatNotes = afterRepeat.filter((n) => n.tag === 'wb-dlv_pushcheck_1');

  const checks = {
    secureContext: secure === true,
    permissionGranted: permission === 'granted',
    swActivated: sw[0].state === 'activated',
    taskNotificationShown: Boolean(taskNote),
    taskTitle: taskNote?.title === taskPayload.title,
    taskBody: taskNote?.body === taskPayload.body,
    taskDeepLink: taskNote?.data?.url === '/task/tsk_pushcheck',
    eventNotificationShown: Boolean(eventNote),
    eventDeepLink: eventNote?.data?.url === '/calendar?focus=evt_pushcheck',
    dedupeByTag: repeatNotes.length === 1,
    noConsoleErrors: cdp.errors.length === 0,
  };

  console.log(`[push-check] 断言：${JSON.stringify(checks, null, 2)}`);
  console.log(`[push-check] 首屏未登录时的预期 401：${JSON.stringify(preLoginErrors)}`);
  console.log(`[push-check] 控制台错误：${JSON.stringify(cdp.errors)}`);

  await evaluate(cdp, closeNotifications);
  const remaining = await evaluate(cdp, readNotifications);
  console.log(`[push-check] 清理后剩余通知：${remaining.length}`);

  const failed = Object.entries(checks).filter(([, ok]) => !ok).map(([name]) => name);
  if (failed.length > 0) {
    console.log(`[push-check] 失败项：${failed.join(', ')}`);
    process.exitCode = 1;
  } else {
    console.log('[push-check] 全部通过');
  }
}

try {
  await main();
} catch (err) {
  console.error(`[push-check] 出错：${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
} finally {
  chrome.kill();
}
